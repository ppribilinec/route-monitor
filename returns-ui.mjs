import {sortRoutes} from './route-tools.mjs?v=3.4';

function element(parent, tag, text = '') {
  const node = document.createElement(tag);
  node.textContent = text;
  parent.append(node);
  return node;
}

export async function returnsDriver({root, token, getRoutes, recordReturn}) {
  root.className = 'mobile';
  root.replaceChildren();
  const data = await getRoutes({token});
  element(root, 'h2', data.depotName);
  element(root, 'h3', 'Příjezd s vratkami');
  if (!data.routes.length) { element(root, 'p', 'Pro toto depo nejsou dostupné žádné aktivní trasy.'); return; }
  const form = element(root, 'form');
  const label = element(form, 'label', 'Vyberte trasu');
  const select = element(label, 'select');
  select.setAttribute('aria-label', 'Trasa');
  select.required = true;
  element(select, 'option', 'Vyberte trasu…').value = '';
  for (const route of sortRoutes(data.routes)) element(select, 'option', route.name + (route.shift ? ' · ' + route.shift : '')).value = route.id;
  const confirm = element(form, 'button', 'Potvrdit příjezd s vratkami');
  confirm.type = 'submit';
  const status = element(form, 'p');
  status.setAttribute('role', 'status');
  let pending;
  form.onsubmit = async event => {
    event.preventDefault();
    if (!select.value || confirm.disabled) return;
    if (!pending || pending.route !== select.value) pending = {token, route: select.value, requestId: crypto.randomUUID()};
    confirm.disabled = true;
    select.disabled = true;
    status.textContent = 'Ukládám…';
    try {
      const result = await recordReturn(pending);
      root.replaceChildren();
      element(root, 'h2', 'Příjezd s vratkami uložen');
      element(root, 'p', result.depotName);
      element(root, 'strong', result.routeName);
      element(root, 'p', 'Děkujeme. Příjezd už znovu nepotvrzujte.');
    } catch (error) {
      status.textContent = error.message;
      confirm.disabled = false;
      select.disabled = false;
      // The same request ID is retained on retry after a lost network response.
    }
  };
}

export function downloadReturnsCsv(records, date, clock) {
  const rows = [['Depo', 'Trasa', 'Směna', 'Datum', 'Příjezd s vratkami'], ...records.map(record => [
    record.depotName, record.routeName, record.shift || '', date, clock(record.arrival),
  ])];
  const csv = '\ufeff' + rows.map(row => row.map(value => '"' + String(value || '')
    .replace(/^[=+@-]/, "'$&").replaceAll('"', '""') + '"').join(';')).join('\n');
  const anchor = document.createElement('a');
  const url = URL.createObjectURL(new Blob([csv], {type: 'text/csv;charset=utf-8'}));
  anchor.href = url;
  anchor.download = 'vratky-' + date + '.csv';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
