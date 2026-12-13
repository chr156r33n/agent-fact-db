export const PROPERTY_PROFILE_UI = String.raw`
function propertyProfileHtml(heading) {
  const profile = state.profiles.find(p => p.list_id === heading?.id);
  const link = qid => '<a href="https://www.wikidata.org/wiki/' + esc(qid) + '" target="_blank" rel="noopener">' + esc(qid) + '</a>';
  return '<div class="toolbar"><strong>Wikidata</strong>' +
    (heading ? '<span>' + (profile?.wikidata_qid ? link(profile.wikidata_qid) : 'No QID') +
    ' · ' + esc(({confirmed:'Confirmed', review:'Needs review', gap:'Gap'})[profile?.status] || 'Unmapped') +
    (profile?.alternate_qid ? ' · Alternate ' + link(profile.alternate_qid) : '') +
    '</span><button id="editprofile">Edit mapping</button>' : '') +
    '<button id="importprofiles">Import CSV</button></div>' +
    (profile?.note ? '<p class="muted">' + esc(profile.note) + '</p>' : '');
}

function bindPropertyProfile(heading) {
  $('#importprofiles').onclick = profileImport;
  if (!heading) return;
  $('#editprofile').onclick = () => {
    const profile = state.profiles.find(p => p.list_id === heading.id);
    const field = (name, label) => '<label>' + label + '<input name="' + name + '" value="' + esc(profile?.[name] || '') + '"></label>';
    const statuses = [['confirmed','Confirmed'],['review','Needs review'],['gap','Gap']];
    modal('<h2>Edit Wikidata mapping</h2>' + field('slug','Provenance slug') +
      field('wikidata_qid','Preferred QID') + field('alternate_qid','Alternate QID') +
      '<label>Status<select name="status">' + statuses.map(([value, label]) => '<option value="' + value + '"' +
      (value === (profile?.status || 'review') ? ' selected' : '') + '>' + label + '</option>').join('') + '</select></label>' +
      field('evidence','Match evidence') + field('note','Review note'), async form => {
        await api('property-profile', {...Object.fromEntries(form), list_id:heading.id, revision:profile?.revision || 0});
        toast('Wikidata mapping saved');
      });
  };
}

function parseProfileCsv(text) {
  const records = [];
  let record = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (char === '"') quoted = false;
      else field += char;
    } else if (char === '"' && !field) quoted = true;
    else if (char === ',') { record.push(field); field = ''; }
    else if (char === '\n' || char === '\r') {
      if (char === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      if (record.some(Boolean)) records.push(record);
      record = []; field = '';
    } else field += char;
  }
  if (quoted) throw Error('CSV has an unclosed quoted field');
  record.push(field);
  if (record.some(Boolean)) records.push(record);
  const header = 'Provenance slug,Property,Wikidata QID,Status,Other QID,Review note,Wikidata item,Match evidence,Property URL';
  if (records.shift()?.join(',') !== header || !records.length) throw Error('Use the Provenance Wikidata mapping CSV');
  return records;
}

function profilePreview(result) {
  return '<div class="tablewrap"><table><thead><tr><th>Property</th><th>QID</th><th>Status</th></tr></thead><tbody>' +
    result.rows.map(row => '<tr><td>' + esc(row.name || row.slug) + '</td><td>' + esc(row.fields[1] || '—') +
      '</td><td>' + esc(row.outcome + (row.outcome === 'Ready' || row.outcome === 'Saved' ? ' · ' + row.fields[3] : '')) +
      '</td></tr>').join('') + '</tbody></table></div>';
}

function profileImport() {
  let rows, approved;
  modal('<h2>Import Wikidata mapping</h2><label>Mapping CSV<input type="file" name="mapping" accept=".csv,text/csv" required></label>',
    async form => {
      if (!approved) {
        const file = form.get('mapping');
        if (file.size > 60000) throw Error('Mapping CSV is too large');
        rows = parseProfileCsv((await file.text()).replace(/^\uFEFF/, ''));
        const preview = await api('property-profiles/import', {rows});
        approved = preview.rows.filter(row => row.outcome === 'Ready').map(row => [row.slug, row.listId]);
        $('#fields').innerHTML = '<h2>Review Wikidata import</h2><p>' + approved.length + ' ready to import</p>' + profilePreview(preview);
        if (approved.length) $('#save').textContent = 'Save ready rows';
        else { $('#save').classList.add('hidden'); $('#cancel').textContent = 'Close'; }
        return false;
      }
      const result = await api('property-profiles/import', {rows, approved, apply:true});
      await load();
      $('#fields').innerHTML = '<h2>Wikidata import results</h2><p>' + result.saved + ' saved</p>' + profilePreview(result);
      $('#save').classList.add('hidden'); $('#cancel').textContent = 'Close';
      return false;
    }, 'Preview');
}
`;
