function invalid(message, status = 400) {
  throw Object.assign(new Error(message), {status});
}

function shortText(value, max) {
  if (typeof value !== 'string' || value.length > max) invalid('Invalid profile field');
  return value.trim();
}

function qid(value) {
  if (value === null || value === '') return null;
  if (typeof value !== 'string' || !/^Q[1-9][0-9]{0,19}$/.test(value)) invalid('Use a Wikidata QID such as Q217708');
  return value;
}

export async function getProfile(db, listId) {
  if (!await db.prepare('SELECT id FROM lists WHERE id=?').bind(listId).first()) invalid('Property not found', 404);
  return db.prepare('SELECT * FROM property_profiles WHERE list_id=?').bind(listId).first();
}

function profileFields(input, previous = {}) {
  const slug = shortText(input.slug ?? previous.slug ?? '', 120);
  if (slug && !/^[a-z0-9-]+$/.test(slug)) invalid('Invalid property slug');
  const preferred = qid(input.wikidata_qid === undefined ? previous.wikidata_qid ?? null : input.wikidata_qid);
  const alternate = qid(input.alternate_qid === undefined ? previous.alternate_qid ?? null : input.alternate_qid);
  const status = input.status ?? previous.status ?? (preferred ? 'review' : 'gap');
  if (!['confirmed', 'review', 'gap'].includes(status) || (status === 'confirmed' && !preferred) || (status === 'gap' && preferred)) invalid('Status and preferred QID do not agree');
  if (preferred && preferred === alternate) invalid('Preferred and alternate QIDs must differ');
  return [slug, preferred, alternate, status, shortText(input.note ?? previous.note ?? '', 2000),
    shortText(input.evidence ?? previous.evidence ?? '', 2000)];
}

const insertSql = `INSERT INTO property_profiles
  (list_id, slug, wikidata_qid, alternate_qid, status, note, evidence, updated_at)
  VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(list_id) DO NOTHING`;

function writeError(error) {
  if (/UNIQUE constraint failed/i.test(error.message)) invalid('This confirmed QID or slug already belongs to another property', 409);
  throw error;
}

export async function saveProfile(db, input) {
  const current = await getProfile(db, input.list_id);
  if (input.revision !== (current?.revision ?? 0)) invalid('Profile changed. Reload before saving.', 409);
  const fields = profileFields(input, current ?? {});
  const time = new Date().toISOString();
  let result;
  try {
    result = current
      ? await db.prepare(`UPDATE property_profiles SET slug=?, wikidata_qid=?, alternate_qid=?, status=?, note=?,
          evidence=?, updated_at=?, revision=revision+1 WHERE list_id=? AND revision=?`)
        .bind(...fields, time, input.list_id, input.revision).run()
      : await db.prepare(insertSql).bind(input.list_id, ...fields, time).run();
  } catch (error) {
    writeError(error);
  }
  if (!result.meta.changes) invalid('Profile changed. Reload before saving.', 409);
  return getProfile(db, input.list_id);
}

function propertyUrl(value) {
  try {
    const url = new URL(value);
    if (!['https:', 'http:'].includes(url.protocol)) return '';
    return url.hostname.toLowerCase().replace(/^www\./, '') + url.pathname.replace(/\/+$/, '');
  } catch {
    return '';
  }
}

function indexBy(rows, key) {
  const index = new Map();
  for (const row of rows) {
    const value = key(row);
    if (!value) continue;
    if (!index.has(value)) index.set(value, new Set());
    index.get(value).add(row.list_id);
  }
  return index;
}

function counts(rows, index) {
  const result = new Map();
  for (const row of rows) if (row[index]) result.set(row[index], (result.get(row[index]) ?? 0) + 1);
  return result;
}

export async function importProfiles(db, input) {
  if (!Array.isArray(input.rows) || input.rows.length > 200) invalid('Provide up to 200 mapping rows');
  if (!input.rows.every(row => Array.isArray(row) && row.length === 9 && row.every(value => typeof value === 'string'))) invalid('Invalid mapping columns');
  const {results: profiles} = await db.prepare('SELECT * FROM property_profiles').all();
  const {results: pages} = await db.prepare('SELECT list_id, url FROM pages').all();
  const bySlug = indexBy(profiles, profile => profile.slug);
  const byUrl = indexBy(pages, page => propertyUrl(page.url));
  const existing = new Map(profiles.map(profile => [profile.list_id, profile]));
  const confirmed = new Map(profiles.filter(profile => profile.status === 'confirmed').map(profile => [profile.wikidata_qid, profile.list_id]));
  const slugs = counts(input.rows, 0);
  const qids = counts(input.rows, 2);
  const planned = input.rows.map(row => {
    const [slug, name, preferred, status, alternate, note, , evidence, url] = row;
    const ids = new Set([...(bySlug.get(slug) ?? []), ...(byUrl.get(propertyUrl(url)) ?? [])]);
    const listId = ids.size === 1 ? [...ids][0] : null;
    const fields = profileFields({slug, wikidata_qid: preferred, alternate_qid: alternate,
      status: !preferred ? 'gap' : status === 'Mapped' ? 'confirmed' : 'review', note, evidence});
    let outcome = 'Ready';
    if (slugs.get(slug) > 1) outcome = 'Repeated slug';
    else if (ids.size > 1) outcome = 'Ambiguous property';
    else if (!listId) outcome = 'Property not found';
    else if (existing.has(listId)) {
      const saved = existing.get(listId);
      const before = [saved.slug, saved.wikidata_qid, saved.alternate_qid, saved.status, saved.note, saved.evidence];
      outcome = fields.every((value, index) => value === before[index]) ? 'Already saved' : 'Existing profile requires review';
    } else if (preferred && (qids.get(preferred) > 1 || confirmed.has(preferred))) outcome = 'Repeated QID';
    return {slug, name, listId, fields, outcome};
  });

  const listCounts = counts(planned.map(row => [row.listId]), 0);
  for (const row of planned) {
    if (row.outcome === 'Ready' && listCounts.get(row.listId) > 1) row.outcome = 'Multiple rows target this property';
  }

  let saved = 0;
  if (input.apply === true) {
    const approved = new Map(Array.isArray(input.approved) ? input.approved : []);
    const ready = planned.filter(row => row.outcome === 'Ready' && approved.get(row.slug) === row.listId);
    if (ready.length) {
      try {
        const time = new Date().toISOString();
        const results = await db.batch(ready.map(row => db.prepare(insertSql).bind(row.listId, ...row.fields, time)));
        results.forEach((result, index) => {
          ready[index].outcome = result.meta.changes ? 'Saved' : 'Profile changed';
          saved += result.meta.changes;
        });
      } catch (error) {
        writeError(error);
      }
    }
  }
  return {saved, rows: planned};
}
