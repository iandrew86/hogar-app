// Hogar: finanzas + mercado. Datos en Supabase, compartidos por los miembros del hogar.
const SB_URL = 'https://pkcdwlynmmkdkaxlwjil.supabase.co';
const SB_KEY = 'sb_publishable_BLhFC6mWv1XHqAjx30c6SA_05Of-omh';
const sb = supabase.createClient(SB_URL, SB_KEY);

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO');
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const CAT_MERCADO = ['Frutas y verduras', 'Despensa', 'Proteínas vegetales', 'Panes sin gluten', 'Panadería y preparados', 'Enlatados y salsas', 'Congelados', 'Snacks y dulces', 'Lácteos', 'Aseo personal', 'Aseo hogar', 'Desechables'];
const TIPOS = { gasto: 'Gasto', ingreso: 'Ingreso', retiro: 'Retiro efectivo', transferencia: 'Transferencia', ahorro: 'Ahorro' };
const AMBITOS = { hogar: 'Casa (gastos del hogar)', catalogo: 'Catálogo de Ángela', empresa: 'Empresa' };
const HORMIGA = 20000;

const S = {
  tab: localStorage.getItem('h-tab') || 'inicio',
  mes: today().slice(0, 7),
  personas: [], cuentas: [], categorias: [], deudas: [], obligaciones: [],
  movs: [], movsPrev: [],
  tiendas: [], productos: [], listas: [], items: [],
  listaId: localStorage.getItem('h-lista'), mTab: 'elegir', fCat: '', fTienda: '', fBus: '',
  filtro: { persona: '', cuenta: '', tipo: '', q: '' },
};

function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), 2600); }
async function q(p) { const { data, error } = await p; if (error) { toast('Error: ' + error.message); throw error; } return data; }
const byId = (arr, id) => arr.find(x => x.id == id);
const nom = (arr, id) => byId(arr, id)?.nombre || '';
function mesRango(m) { const [y, mo] = m.split('-').map(Number); const fin = new Date(y, mo, 0).getDate(); return [`${m}-01`, `${m}-${String(fin).padStart(2, '0')}`]; }
function mesMover(m, d) { let [y, mo] = m.split('-').map(Number); mo += d; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return `${y}-${String(mo).padStart(2, '0')}`; }

// ---------- Auth ----------
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const miembro = await sb.from('miembros').select('email').limit(1);
  if (!miembro.data?.length) { showLogin('Tu cuenta existe pero todavía no está autorizada en el hogar. Pide que la activen.'); return; }
  $('#login').classList.add('hidden'); $('#app').classList.remove('hidden');
  await loadBase(); await loadMes(); render();
}
function showLogin(msg = '') { $('#app').classList.add('hidden'); $('#login').classList.remove('hidden'); $('#lg-msg').textContent = msg; }
$('#lg-in').onclick = async () => {
  const { error } = await sb.auth.signInWithPassword({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value });
  if (error) return $('#lg-msg').textContent = error.message.includes('confirm') ? 'Falta activar tu correo. Avísale a Andrés.' : 'Correo o contraseña incorrectos.';
  boot();
};
$('#lg-up').onclick = async () => {
  const { error } = await sb.auth.signUp({ email: $('#lg-email').value.trim(), password: $('#lg-pass').value, options: { emailRedirectTo: location.origin } });
  $('#lg-msg').textContent = error ? error.message : 'Cuenta creada. Cuando la activen, entra con tu correo y contraseña.';
};

// ---------- Carga ----------
async function loadBase() {
  [S.personas, S.cuentas, S.categorias, S.deudas, S.obligaciones, S.tiendas, S.productos, S.listas] = await Promise.all([
    q(sb.from('personas').select('*').order('id')),
    q(sb.from('cuentas').select('*').order('persona_id').order('id')),
    q(sb.from('categorias').select('*').order('tipo').order('orden')),
    q(sb.from('deudas').select('*').order('id')),
    q(sb.from('obligaciones').select('*').order('dia', { nullsFirst: false })),
    q(sb.from('tiendas').select('*').order('nombre')),
    q(sb.from('productos').select('*').order('nombre')),
    q(sb.from('listas').select('*').order('fecha', { ascending: false })),
  ]);
  S.items = await q(sb.from('lista_items').select('*'));
  if (!S.listaId || !byId(S.listas, S.listaId)) S.listaId = S.listas[0]?.id;
}
async function loadMes() {
  const [a, b] = mesRango(S.mes), [pa, pb] = mesRango(mesMover(S.mes, -1));
  [S.movs, S.movsPrev, S.allMovs] = await Promise.all([
    q(sb.from('movimientos').select('*').gte('fecha', a).lte('fecha', b).order('fecha', { ascending: false }).order('id', { ascending: false })),
    q(sb.from('movimientos').select('tipo,valor,categoria_id').gte('fecha', pa).lte('fecha', pb)),
    q(sb.from('movimientos').select('tipo,valor,fecha,cuenta_id,cuenta_destino_id')),
  ]);
}

// ---------- Navegación ----------
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; localStorage.setItem('h-tab', S.tab); render(); scrollTo(0, 0); });
$('#m-prev').onclick = async () => { S.mes = mesMover(S.mes, -1); await loadMes(); render(); };
$('#m-next').onclick = async () => { S.mes = mesMover(S.mes, 1); await loadMes(); render(); };
$('#fab').onclick = () => S.tab === 'mercado' ? formProducto() : formMov();

function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === S.tab));
  const [y, m] = S.mes.split('-');
  $('#m-label').textContent = `${MESES[+m - 1]} ${y}`;
  $('#fab').textContent = S.tab === 'mercado' ? '+ Producto' : '+ Registrar';
  $('#fab').classList.toggle('hidden', S.tab === 'mas' || S.tab === 'deudas');
  $('header').classList.toggle('hidden', !['inicio', 'movs'].includes(S.tab));
  const v = $('#view');
  ({ inicio: vInicio, movs: vMovs, mercado: vMercado, deudas: vDeudas, mas: vMas })[S.tab](v);
}

// ---------- Cálculos ----------
function totales(movs) {
  const t = { ingreso: 0, gasto: 0, ahorro: 0, retiro: 0 };
  movs.forEach(x => { if (t[x.tipo] != null) t[x.tipo] += +x.valor; });
  t.saldo = t.ingreso - t.gasto - t.ahorro;
  return t;
}
const pct = (a, b) => b ? Math.round((a - b) / b * 100) : null;
function cmp(a, b, invert) {
  const p = pct(a, b); if (p == null) return '<span class="muted small">sin mes anterior</span>';
  if (Math.abs(p) < 1) return '<span class="muted small">= igual</span>';
  const good = invert ? p < 0 : p > 0;
  return `<span class="small ${good ? 'pos' : 'neg'}">${p > 0 ? '▲' : '▼'} ${Math.abs(p)}% vs mes anterior</span>`;
}

// ---------- Botones de registro ----------
const QUICK = `<div class="quick"><button class="btn acc" data-nuevo="gasto">− Registrar gasto</button><button class="btn primary" data-nuevo="ingreso">+ Registrar ingreso</button><button class="btn" data-nuevo="retiro">Retiro / transferencia</button></div>`;
function bindQuick(v) { v.querySelectorAll('[data-nuevo]').forEach(b => b.onclick = () => formMov({ tipo: b.dataset.nuevo })); }

// ---------- Saldos por cuenta ----------
function saldoCuenta(c) {
  if (!c.fecha_inicial) return null;
  let s = +c.saldo_inicial || 0;
  (S.allMovs || []).forEach(x => {
    if (x.fecha < c.fecha_inicial) return;
    const v = +x.valor;
    if (x.cuenta_id === c.id) s += x.tipo === 'ingreso' ? v : -v;
    if (x.cuenta_destino_id === c.id && x.tipo !== 'ingreso' && x.tipo !== 'gasto') s += v;
  });
  return s;
}
function cardSaldos() {
  const cs = S.cuentas.filter(c => c.activa !== false && c.fecha_inicial);
  if (!cs.length) return `<div class="card"><h3>Plata disponible</h3><p class="muted">Todavía no hay saldos iniciales. Ve a <b>Más → Cuentas</b>, toca cada cuenta y escribe cuánto tiene hoy.</p></div>`;
  const dispo = cs.filter(c => c.tipo !== 'tarjeta' && c.tipo !== 'credito');
  const tarj = cs.filter(c => c.tipo === 'tarjeta' || c.tipo === 'credito');
  const tot = dispo.reduce((s, c) => s + saldoCuenta(c), 0);
  return `<div class="card"><div class="row between"><h3>Plata disponible</h3><b class="${tot < 0 ? 'neg' : 'pos'}">${fmt(tot)}</b></div><div class="list">${dispo.map(c => { const v = saldoCuenta(c); return `<div class="it"><span>${esc(c.nombre)}</span><b class="${v < 0 ? 'neg' : ''}">${fmt(v)}</b></div>`; }).join('')}
  ${tarj.map(c => `<div class="it"><span>${esc(c.nombre)} <span class="muted small">(deuda)</span></span><b class="neg">${fmt(-saldoCuenta(c))}</b></div>`).join('')}</div></div>`;
}

// ---------- Inicio ----------
function vInicio(v) {
  const t = totales(S.movs), tp = totales(S.movsPrev);
  const [y, mo] = S.mes.split('-').map(Number);
  const diasMes = new Date(y, mo, 0).getDate();
  const esActual = S.mes === today().slice(0, 7);
  const dia = esActual ? new Date().getDate() : diasMes;
  const proy = esActual && dia > 3 ? t.gasto / dia * diasMes : null;

  const porPersona = S.personas.map(p => ({ p, v: S.movs.filter(x => x.tipo === 'ingreso' && x.persona_id === p.id).reduce((s, x) => s + +x.valor, 0) }));
  const gCat = {};
  S.movs.filter(x => x.tipo === 'gasto').forEach(x => gCat[x.categoria_id] = (gCat[x.categoria_id] || 0) + +x.valor);
  const cats = S.categorias.filter(c => c.tipo === 'gasto' && (gCat[c.id] || c.tope)).sort((a, b) => (gCat[b.id] || 0) - (gCat[a.id] || 0));
  const hormiga = S.movs.filter(x => x.tipo === 'gasto' && +x.valor <= HORMIGA);
  const efectivoIds = S.cuentas.filter(c => c.tipo === 'efectivo').map(c => c.id);
  const retiros = S.movs.filter(x => x.tipo === 'retiro').reduce((s, x) => s + +x.valor, 0);
  const gEfec = S.movs.filter(x => x.tipo === 'gasto' && efectivoIds.includes(x.cuenta_id)).reduce((s, x) => s + +x.valor, 0);
  const pagadas = new Set(S.movs.filter(x => x.obligacion_id).map(x => x.obligacion_id));
  const obl = S.obligaciones.filter(o => o.activa);
  const oblPend = obl.filter(o => !pagadas.has(o.id));
  const pendTotal = oblPend.reduce((s, o) => s + +o.valor, 0);
  const deudaTotal = S.deudas.filter(d => d.activa && d.ambito === 'hogar').reduce((s, d) => s + +d.saldo, 0);

  const lect = [];
  if (t.ingreso) lect.push(`Van gastados ${Math.round(t.gasto / t.ingreso * 100)}% de los ingresos del mes.`);
  if (proy) lect.push(`A este ritmo el mes cierra con gastos de ${fmt(proy)}.`);
  const dispoCs = S.cuentas.filter(c => c.fecha_inicial && c.tipo !== 'tarjeta' && c.tipo !== 'credito');
  const base = dispoCs.length ? dispoCs.reduce((s, c) => s + saldoCuenta(c), 0) : null;
  if (pendTotal) lect.push(`Faltan ${oblPend.length} obligaciones por pagar: ${fmt(pendTotal)}.` + (base != null ? ` Con la plata disponible hoy (${fmt(base)}) quedarían ${fmt(base - pendTotal)}.` : ' Pon los saldos de las cuentas en Más → Cuentas para ver si alcanza.'));
  if (cats[0] && gCat[cats[0].id]) lect.push(`La categoría más pesada es ${cats[0].nombre} (${fmt(gCat[cats[0].id])}).`);
  if (hormiga.length) lect.push(`${hormiga.length} gastos hormiga suman ${fmt(hormiga.reduce((s, x) => s + +x.valor, 0))}.`);
  if (base != null && base - pendTotal < 0) lect.push('<b class="neg">Ojo: con lo que falta por pagar, el mes queda en rojo.</b>');

  v.innerHTML = QUICK + `
  <div class="grid" style="margin-bottom:12px">
    <div class="kpi"><div class="l">Ingresos</div><div class="v ing">${fmt(t.ingreso)}</div>${cmp(t.ingreso, tp.ingreso)}</div>
    <div class="kpi"><div class="l">Gastos</div><div class="v gas">${fmt(t.gasto)}</div>${cmp(t.gasto, tp.gasto, true)}</div>
    <div class="kpi"><div class="l">Saldo del mes</div><div class="v ${t.saldo < 0 ? 'neg' : 'pos'}">${fmt(t.saldo)}</div><span class="small muted">ahorro ${fmt(t.ahorro)}</span></div>
    <div class="kpi"><div class="l">Por pagar este mes</div><div class="v">${fmt(pendTotal)}</div><span class="small muted">${oblPend.length} de ${obl.length} pendientes</span></div>
  </div>
  ${cardSaldos()}
  <div class="card"><h3>Lectura del mes</h3>${lect.length ? lect.map(l => `<p style="margin:4px 0">${l}</p>`).join('') : '<p class="muted">Todavía no hay movimientos este mes. Toca + para registrar.</p>'}</div>
  <div class="cols2">
    <div class="card"><h3>Ingresos por persona</h3><div class="list">${porPersona.map(x => `<div class="it"><span>${esc(x.p.nombre)}</span><b class="ing">${fmt(x.v)}</b></div>`).join('')}</div></div>
    <div class="card"><h3>Efectivo</h3><div class="list">
      <div class="it"><span>Retiros de cajero</span><b>${fmt(retiros)}</b></div>
      <div class="it"><span>Gastos registrados en efectivo</span><b>${fmt(gEfec)}</b></div>
      <div class="it"><span>Sin justificar</span><b class="${retiros - gEfec > 0 ? 'neg' : ''}">${fmt(Math.max(0, retiros - gEfec))}</b></div></div></div>
  </div>
  <div class="card"><h3>Obligaciones del mes</h3><p class="small muted" style="margin-top:-6px">Al tocar "Pagar" se abre el registro del gasto ya lleno. Eliges la cuenta, guardas, y queda marcada como pagada.</p><div class="list">${obl.map(o => {
    const ok = pagadas.has(o.id);
    return `<div class="it ${ok ? 'done' : ''}"><div><div class="t">${esc(o.nombre)}</div><div class="s">${o.dia ? 'día ' + o.dia + ' · ' : ''}${fmt(o.valor)}</div></div>${ok ? '<span class="chip cheap">Pagado</span>' : `<button class="btn sm" data-pagar="${o.id}">Pagar</button>`}</div>`;
  }).join('')}</div></div>
  <div class="card"><h3>Gasto por categoría</h3>${cats.length ? cats.map(c => {
    const g = gCat[c.id] || 0, tope = +c.tope || 0, p = tope ? Math.min(100, g / tope * 100) : 0;
    return `<div style="margin:8px 0"><div class="row between"><span>${esc(c.nombre)}</span><span>${fmt(g)}${tope ? ' <span class="muted small">/ ' + fmt(tope) + '</span>' : ''}</span></div>${tope ? `<div class="bar ${g > tope ? 'over' : ''}"><div style="width:${p}%"></div></div>` : ''}</div>`;
  }).join('') : '<p class="muted">Sin gastos todavía.</p>'}</div>
  <div class="card"><h3>Deuda del hogar</h3><div class="row between"><span>Saldo total</span><b class="neg">${fmt(deudaTotal)}</b></div><p class="small muted">Actualiza los saldos en la pestaña Deudas.</p></div>`;
  bindQuick(v);
  v.querySelectorAll('[data-pagar]').forEach(b => b.onclick = () => {
    const o = byId(S.obligaciones, b.dataset.pagar);
    formMov({ tipo: 'gasto', valor: o.valor, categoria_id: o.categoria_id, cuenta_id: o.cuenta_id, descripcion: o.nombre, obligacion_id: o.id, deuda_id: o.deuda_id });
  });
}

// ---------- Movimientos ----------
function vMovs(v) {
  const f = S.filtro;
  const lista = S.movs.filter(x => (!f.persona || x.persona_id == f.persona) && (!f.cuenta || x.cuenta_id == f.cuenta || x.cuenta_destino_id == f.cuenta) && (!f.tipo || x.tipo === f.tipo) && (!f.q || (x.descripcion || '').toLowerCase().includes(f.q.toLowerCase())));
  const tot = totales(lista);
  v.innerHTML = QUICK + `
  <div class="card"><div class="grid">
    <select id="f-persona"><option value="">Todas las personas</option>${S.personas.map(p => `<option value="${p.id}" ${f.persona == p.id ? 'selected' : ''}>${esc(p.nombre)}</option>`).join('')}</select>
    <select id="f-cuenta"><option value="">Todas las cuentas</option>${S.cuentas.map(c => `<option value="${c.id}" ${f.cuenta == c.id ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
    <select id="f-tipo"><option value="">Todos los tipos</option>${Object.entries(TIPOS).map(([k, n]) => `<option value="${k}" ${f.tipo === k ? 'selected' : ''}>${n}</option>`).join('')}</select>
    <input id="f-q" placeholder="Buscar" value="${esc(f.q)}">
  </div><p class="small muted" style="margin:8px 0 0">${lista.length} movimientos · ingresos ${fmt(tot.ingreso)} · gastos ${fmt(tot.gasto)}</p></div>
  <div class="card list">${lista.map(x => {
    const signo = x.tipo === 'ingreso' ? '+' : x.tipo === 'gasto' ? '−' : '';
    const cls = x.tipo === 'ingreso' ? 'ing' : x.tipo === 'gasto' ? 'gas' : 'muted';
    const det = [x.fecha.slice(8) + '/' + x.fecha.slice(5, 7), TIPOS[x.tipo], nom(S.categorias, x.categoria_id), nom(S.cuentas, x.cuenta_id) + (x.cuenta_destino_id ? ' → ' + nom(S.cuentas, x.cuenta_destino_id) : ''), nom(S.personas, x.persona_id), x.ambito !== 'hogar' ? AMBITOS[x.ambito] : ''].filter(Boolean).join(' · ');
    return `<div class="it" data-id="${x.id}"><div><div class="t">${esc(x.descripcion || nom(S.categorias, x.categoria_id) || TIPOS[x.tipo])}</div><div class="s">${esc(det)}</div></div><b class="${cls}">${signo}${fmt(x.valor)}</b></div>`;
  }).join('') || '<p class="muted">Todavía no hay movimientos este mes. Usa los botones de arriba para registrar el primero.</p>'}</div>`;
  bindQuick(v);
  ['persona', 'cuenta', 'tipo'].forEach(k => $('#f-' + k).onchange = e => { f[k] = e.target.value; vMovs(v); });
  $('#f-q').oninput = e => { f.q = e.target.value; clearTimeout(S._qh); S._qh = setTimeout(() => { vMovs(v); const i = $('#f-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
  v.querySelectorAll('.it[data-id]').forEach(el => el.onclick = () => formMov(byId(S.movs, el.dataset.id)));
}

// ---------- Formulario de movimiento ----------
function opts(arr, sel, vacio) { return (vacio ? `<option value="">${vacio}</option>` : '') + arr.map(x => `<option value="${x.id}" ${x.id == sel ? 'selected' : ''}>${esc(x.nombre)}</option>`).join(''); }
function formMov(m = {}) {
  const edit = !!m.id;
  const d = { tipo: 'gasto', fecha: today(), ambito: 'hogar', ...m };
  const F = $('#dlg-form');
  const draw = () => {
    const tipo = d.tipo;
    const cats = S.categorias.filter(c => c.tipo === (tipo === 'ingreso' ? 'ingreso' : 'gasto'));
    const necesitaDestino = tipo === 'retiro' || tipo === 'transferencia' || tipo === 'ahorro';
    const destinos = tipo === 'retiro' ? S.cuentas.filter(c => c.tipo === 'efectivo') : S.cuentas;
    F.innerHTML = `
      <h3 style="margin-top:0">${edit ? 'Editar' : 'Registrar'} movimiento</h3>
      <div class="seg">${Object.entries(TIPOS).map(([k, n]) => `<button type="button" class="btn sm ${k === tipo ? 'on' : ''}" data-t="${k}">${n}</button>`).join('')}</div>
      <label>Valor</label><input id="mv-valor" inputmode="numeric" value="${d.valor ? Math.round(d.valor) : ''}" placeholder="0">
      <div class="row"><div style="flex:1"><label>Fecha</label><input id="mv-fecha" type="date" value="${d.fecha}"></div>
      <div style="flex:1"><label>${tipo === 'ingreso' ? 'Entró a' : 'Salió de'}</label><select id="mv-cuenta">${opts(S.cuentas, d.cuenta_id, 'Elegir cuenta')}</select></div></div>
      ${necesitaDestino ? `<label>${tipo === 'retiro' ? 'Efectivo de' : 'Hacia'}</label><select id="mv-destino">${opts(destinos, d.cuenta_destino_id, 'Elegir')}</select>` : ''}
      ${tipo === 'gasto' || tipo === 'ingreso' ? `<label>Categoría</label><select id="mv-cat">${opts(cats, d.categoria_id, 'Elegir categoría')}</select>` : ''}
      <div class="row"><div style="flex:1"><label>${tipo === 'ingreso' ? 'De quién es' : 'Persona'}</label><select id="mv-persona">${opts(S.personas, d.persona_id, 'Según la cuenta')}</select></div>
      <div style="flex:1"><label>¿De qué bolsillo es?</label><select id="mv-ambito">${Object.entries(AMBITOS).map(([k, n]) => `<option value="${k}" ${d.ambito === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
      ${tipo === 'gasto' ? `<label>Abona a deuda (opcional)</label><select id="mv-deuda">${opts(S.deudas.filter(x => x.activa), d.deuda_id, 'Ninguna')}</select>` : ''}
      <label>Descripción</label><input id="mv-desc" value="${esc(d.descripcion || '')}" placeholder="Ej: D1, gasolina, quincena">
      <div class="row between" style="margin-top:14px">
        ${edit ? '<button type="button" class="btn danger" id="mv-del">Borrar</button>' : '<span></span>'}
        <div class="row"><button type="button" class="btn" id="mv-x">Cancelar</button><button type="button" class="btn primary" id="mv-ok">Guardar</button></div>
      </div>`;
    F.querySelectorAll('[data-t]').forEach(b => b.onclick = () => { leer(); d.tipo = b.dataset.t; draw(); });
    $('#mv-x').onclick = () => $('#dlg').close();
    $('#mv-ok').onclick = guardar;
    if (edit) $('#mv-del').onclick = async () => { await q(sb.from('movimientos').delete().eq('id', d.id)); $('#dlg').close(); toast('Borrado'); await loadMes(); render(); };
  };
  const leer = () => {
    const g = id => $(id)?.value;
    d.valor = Number((g('#mv-valor') || '').replace(/[^\d]/g, '')) || d.valor;
    d.fecha = g('#mv-fecha') || d.fecha; d.cuenta_id = g('#mv-cuenta') || null; d.cuenta_destino_id = g('#mv-destino') || null;
    d.categoria_id = g('#mv-cat') || null; d.persona_id = g('#mv-persona') || null; d.ambito = g('#mv-ambito') || 'hogar';
    d.deuda_id = g('#mv-deuda') || null; d.descripcion = g('#mv-desc') || '';
  };
  const guardar = async () => {
    leer();
    if (!d.valor) return toast('Escribe el valor');
    if (!d.cuenta_id) return toast('Elige la cuenta');
    if (['retiro', 'transferencia', 'ahorro'].includes(d.tipo) && !d.cuenta_destino_id && d.tipo !== 'ahorro') return toast('Elige el destino');
    if (!d.persona_id) d.persona_id = byId(S.cuentas, d.cuenta_id)?.persona_id || null;
    const row = { tipo: d.tipo, valor: d.valor, fecha: d.fecha, cuenta_id: +d.cuenta_id, cuenta_destino_id: d.cuenta_destino_id ? +d.cuenta_destino_id : null, categoria_id: ['gasto', 'ingreso'].includes(d.tipo) && d.categoria_id ? +d.categoria_id : null, persona_id: d.persona_id ? +d.persona_id : null, ambito: d.ambito, descripcion: d.descripcion, obligacion_id: d.obligacion_id || null, deuda_id: d.tipo === 'gasto' && d.deuda_id ? +d.deuda_id : null, lista_id: d.lista_id || null };
    if (edit) await q(sb.from('movimientos').update(row).eq('id', d.id));
    else await q(sb.from('movimientos').insert(row));
    $('#dlg').close(); toast('Guardado');
    if (row.fecha.slice(0, 7) !== S.mes) S.mes = row.fecha.slice(0, 7);
    await loadMes(); render();
  };
  draw(); $('#dlg').showModal();
}

// ---------- Mercado ----------
const lista = () => byId(S.listas, S.listaId);
const itemsDe = lid => S.items.filter(x => x.lista_id === lid);
const step = u => (u === 'kg' || u === 'lb') ? 0.5 : 1;
function grupoKey(p) { return ((p.grupo || p.nombre).trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '')) + '|' + (p.unidad || ''); }
function comparativo() {
  const g = {};
  S.productos.forEach(p => (g[grupoKey(p)] ||= []).push(p));
  const res = {};
  Object.values(g).forEach(arr => { if (arr.length < 2) return; const min = arr.reduce((a, b) => +a.precio <= +b.precio ? a : b); arr.forEach(p => res[p.id] = { min, ahorro: +p.precio - +min.precio, n: arr.length }); });
  return res;
}
function historial(pid, lidActual) {
  const prev = S.items.filter(x => x.producto_id === pid && x.lista_id !== lidActual).map(x => ({ ...x, f: byId(S.listas, x.lista_id)?.fecha || '' })).sort((a, b) => b.f.localeCompare(a.f));
  return prev[0] ? { ultimo: prev[0], veces: prev.length } : null;
}
function vMercado(v) {
  const L = lista();
  if (!L) { v.innerHTML = `<div class="card"><p>No hay listas.</p><button class="btn primary" id="nl">Nueva lista</button></div>`; $('#nl').onclick = nuevaLista; return; }
  const its = itemsDe(L.id), map = Object.fromEntries(its.map(x => [x.producto_id, x]));
  const total = its.reduce((s, x) => s + x.cantidad * x.precio, 0);
  const carro = its.filter(x => x.comprado).reduce((s, x) => s + x.cantidad * x.precio, 0);
  const pres = +L.presupuesto || 0, p = pres ? total / pres : 0;
  const comp = comparativo();
  const t = totales(S.movs);
  v.innerHTML = `
  <div class="card sticky-total">
    <div class="row between"><select id="ml" style="flex:1">${S.listas.map(l => `<option value="${l.id}" ${l.id === L.id ? 'selected' : ''}>${esc(l.nombre || 'Lista')} · ${l.fecha}${l.cerrada ? ' ✓' : ''}</option>`).join('')}</select><button class="btn sm" id="nl">Nueva</button></div>
    <div class="row between" style="margin-top:8px"><span>Total <b>${fmt(total)}</b> · en el carro ${fmt(carro)}</span><button class="btn sm" id="pres">${pres ? 'Tope ' + fmt(pres) : 'Poner tope'}</button></div>
    ${pres ? `<div class="bar ${p > 1 ? 'over' : ''}"><div style="width:${Math.min(100, p * 100)}%;${p >= .9 && p <= 1 ? 'background:#e9b44c' : ''}"></div></div>` : ''}
    <p class="small muted" style="margin:6px 0 0">Saldo del mes en finanzas: <b class="${t.saldo < 0 ? 'neg' : ''}">${fmt(t.saldo)}</b>${L.cerrada ? ' · <span class="chip cheap">Compra cerrada y registrada</span>' : ''}</p>
  </div>
  <div class="tabs2">${[['elegir', 'Elegir'], ['lista', `Mi lista (${its.length})`], ['precios', 'Precios']].map(([k, n]) => `<button class="btn ${S.mTab === k ? 'on' : ''}" data-mt="${k}">${n}</button>`).join('')}</div>
  <div id="mv"></div>`;
  $('#ml').onchange = e => { S.listaId = e.target.value; localStorage.setItem('h-lista', S.listaId); vMercado(v); };
  $('#nl').onclick = nuevaLista;
  $('#pres').onclick = async () => { const val = prompt('Tope de esta lista (0 para quitar)', pres || ''); if (val == null) return; L.presupuesto = Number(val.replace(/[^\d]/g, '')) || 0; await q(sb.from('listas').update({ presupuesto: L.presupuesto }).eq('id', L.id)); vMercado(v); };
  v.querySelectorAll('[data-mt]').forEach(b => b.onclick = () => { S.mTab = b.dataset.mt; vMercado(v); });
  const mv = $('#mv');

  if (S.mTab === 'elegir') {
    const prods = S.productos.filter(p => (!S.fCat || p.categoria === S.fCat) && (!S.fTienda || p.tienda === S.fTienda) && (!S.fBus || p.nombre.toLowerCase().includes(S.fBus.toLowerCase())));
    mv.innerHTML = `<div class="card"><div class="grid">
      <input id="fb" placeholder="Buscar producto" value="${esc(S.fBus)}">
      <select id="fc"><option value="">Todas las categorías</option>${CAT_MERCADO.map(c => `<option ${S.fCat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <select id="ft"><option value="">Todas las tiendas</option>${S.tiendas.map(t => `<option ${S.fTienda === t.nombre ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select>
    </div></div>
    <div class="card list">${prods.map(pr => {
      const e = map[pr.id], c = comp[pr.id];
      const tag = c ? (c.min.id === pr.id ? '<span class="chip cheap">Más barato</span>' : `<span class="chip up">${fmt(c.ahorro)} más caro que ${esc(c.min.tienda)}</span>`) : '';
      return `<div class="it"><div style="flex:1" data-ep="${pr.id}"><div class="t">${esc(pr.nombre)}</div><div class="s">${fmt(pr.precio)}${pr.unidad ? ' / ' + esc(pr.unidad) : ''} · ${esc(pr.tienda || '')} ${tag}</div></div>
      <div class="qty"><button data-q="${pr.id}" data-d="-1">−</button><span>${e ? +e.cantidad : 0}</span><button data-q="${pr.id}" data-d="1">+</button></div></div>`;
    }).join('') || '<p class="muted">Sin productos. Toca + para crear uno.</p>'}</div>`;
    $('#fb').oninput = e => { S.fBus = e.target.value; clearTimeout(S._fb); S._fb = setTimeout(() => { vMercado(v); const i = $('#fb'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
    $('#fc').onchange = e => { S.fCat = e.target.value; vMercado(v); };
    $('#ft').onchange = e => { S.fTienda = e.target.value; vMercado(v); };
    mv.querySelectorAll('[data-ep]').forEach(el => el.onclick = () => formProducto(byId(S.productos, el.dataset.ep)));
  }

  if (S.mTab === 'lista') {
    const grupos = {};
    its.forEach(x => { const pr = byId(S.productos, x.producto_id); if (pr) (grupos[pr.categoria || 'Otros'] ||= []).push([x, pr]); });
    const orden = [...CAT_MERCADO, ...Object.keys(grupos).filter(k => !CAT_MERCADO.includes(k))].filter(k => grupos[k]);
    let ahorroPosible = 0;
    mv.innerHTML = orden.map(cat => `<div class="card"><div class="row between"><h3>${esc(cat)}</h3><span class="muted small">${fmt(grupos[cat].reduce((s, [x]) => s + x.cantidad * x.precio, 0))}</span></div><div class="list">${grupos[cat].map(([x, pr]) => {
      const c = comp[pr.id], h = historial(pr.id, L.id);
      let extra = '';
      if (c && c.min.id !== pr.id) { ahorroPosible += c.ahorro * x.cantidad; extra += ` <button class="btn sm" data-sw="${pr.id}" data-to="${c.min.id}">Cambiar a ${esc(c.min.tienda)} (−${fmt(c.ahorro)})</button>`; }
      if (h) { const dif = +pr.precio - +h.ultimo.precio; extra += ` <span class="chip ${dif > 0 ? 'up' : dif < 0 ? 'cheap' : ''}">Última vez ${h.ultimo.f}: ${fmt(h.ultimo.precio)}</span>`; }
      return `<div class="it ${x.comprado ? 'done' : ''}"><input type="checkbox" style="width:22px;height:22px" data-b="${pr.id}" ${x.comprado ? 'checked' : ''}>
      <div style="flex:1"><div class="t">${esc(pr.nombre)}</div><div class="s">${fmt(x.precio)} × ${+x.cantidad} = ${fmt(x.precio * x.cantidad)} · ${esc(pr.tienda || '')}${extra}</div></div>
      <div class="qty"><button data-q="${pr.id}" data-d="-1">−</button><span>${+x.cantidad}</span><button data-q="${pr.id}" data-d="1">+</button></div></div>`;
    }).join('')}</div></div>`).join('') || '<div class="card muted">La lista está vacía. Ve a Elegir.</div>';
    mv.innerHTML += `<div class="card">
      ${ahorroPosible > 0 ? `<p>Si cambias a la opción más barata ahorras <b class="pos">${fmt(ahorroPosible)}</b>.</p>` : ''}
      <div class="row wrap"><button class="btn" id="qc">Quitar lo comprado</button><button class="btn danger" id="vc">Vaciar lista</button>
      ${L.cerrada ? '' : '<button class="btn acc" id="cc">Cerrar compra y registrar gasto</button>'}</div></div>`;
    mv.querySelectorAll('[data-b]').forEach(c => c.onchange = async () => { const x = map[c.dataset.b]; x.comprado = c.checked; await q(sb.from('lista_items').update({ comprado: x.comprado }).eq('lista_id', L.id).eq('producto_id', x.producto_id)); vMercado(v); });
    mv.querySelectorAll('[data-sw]').forEach(b => b.onclick = async () => {
      const x = map[b.dataset.sw], to = byId(S.productos, b.dataset.to);
      await q(sb.from('lista_items').delete().eq('lista_id', L.id).eq('producto_id', x.producto_id));
      await q(sb.from('lista_items').upsert({ lista_id: L.id, producto_id: to.id, cantidad: x.cantidad, comprado: false, precio: to.precio }));
      S.items = await q(sb.from('lista_items').select('*')); vMercado(v);
    });
    $('#qc').onclick = async () => { await q(sb.from('lista_items').delete().eq('lista_id', L.id).eq('comprado', true)); S.items = S.items.filter(x => !(x.lista_id === L.id && x.comprado)); vMercado(v); };
    $('#vc').onclick = async () => { if (!confirm('¿Vaciar toda la lista?')) return; await q(sb.from('lista_items').delete().eq('lista_id', L.id)); S.items = S.items.filter(x => x.lista_id !== L.id); vMercado(v); };
    if ($('#cc')) $('#cc').onclick = () => cerrarCompra(L, carro || total);
  }

  if (S.mTab === 'precios') {
    const g = {};
    S.productos.forEach(p => (g[grupoKey(p)] ||= []).push(p));
    const multi = Object.values(g).filter(a => a.length > 1);
    const tiendaGasto = {};
    S.items.forEach(x => { const pr = byId(S.productos, x.producto_id), l = byId(S.listas, x.lista_id); if (pr && l?.cerrada) tiendaGasto[pr.tienda] = (tiendaGasto[pr.tienda] || 0) + x.cantidad * x.precio; });
    mv.innerHTML = `<div class="card"><h3>Productos con varias opciones</h3>${multi.length ? multi.map(a => { const s = [...a].sort((x, y) => x.precio - y.precio); return `<div style="margin:8px 0"><b>${esc(s[0].grupo || s[0].nombre)}</b>${s.map((p, i) => `<div class="row between small"><span>${esc(p.nombre)} · ${esc(p.tienda)}</span><span class="${i ? 'neg' : 'pos'}">${fmt(p.precio)}</span></div>`).join('')}</div>`; }).join('') : '<p class="muted">Para comparar, pon el mismo texto en "Comparar con" en productos equivalentes de distintas tiendas.</p>'}</div>
    <div class="card"><h3>Gasto histórico por tienda (listas cerradas)</h3><div class="list">${Object.entries(tiendaGasto).sort((a, b) => b[1] - a[1]).map(([t, val]) => `<div class="it"><span>${esc(t)}</span><b>${fmt(val)}</b></div>`).join('') || '<p class="muted">Sin compras cerradas.</p>'}</div></div>`;
  }

  mv.querySelectorAll('[data-q]').forEach(b => b.onclick = async e => {
    e.stopPropagation();
    const pr = byId(S.productos, b.dataset.q), e0 = map[pr.id], st = step(pr.unidad);
    const nq = Math.max(0, Math.round(((e0 ? +e0.cantidad : 0) + st * +b.dataset.d) * 100) / 100);
    if (nq === 0) { await q(sb.from('lista_items').delete().eq('lista_id', L.id).eq('producto_id', pr.id)); S.items = S.items.filter(x => !(x.lista_id === L.id && x.producto_id === pr.id)); }
    else { const row = { lista_id: L.id, producto_id: pr.id, cantidad: nq, comprado: e0?.comprado || false, precio: e0 ? e0.precio : pr.precio }; await q(sb.from('lista_items').upsert(row)); if (e0) Object.assign(e0, row); else S.items.push(row); }
    vMercado(v);
  });
}
async function nuevaLista() {
  const nombre = prompt('Nombre de la lista', 'Mercado'); if (nombre == null) return;
  const copiar = lista() && itemsDe(S.listaId).length && confirm('¿Copiar los productos de la lista actual?');
  const id = 'l-' + Date.now().toString(36);
  const row = { id, nombre, fecha: today(), presupuesto: lista()?.presupuesto || 0 };
  await q(sb.from('listas').insert(row));
  if (copiar) { const rows = itemsDe(S.listaId).map(x => ({ lista_id: id, producto_id: x.producto_id, cantidad: x.cantidad, comprado: false, precio: byId(S.productos, x.producto_id)?.precio || x.precio })); if (rows.length) await q(sb.from('lista_items').insert(rows)); }
  S.listaId = id; localStorage.setItem('h-lista', id); await loadBase(); S.mTab = 'elegir'; render();
}
function cerrarCompra(L, total) {
  const F = $('#dlg-form');
  const cat = S.categorias.find(c => c.nombre === 'Mercado' && c.tipo === 'gasto');
  F.innerHTML = `<h3 style="margin-top:0">Cerrar compra</h3><p class="small muted">Se registra como gasto en la categoría Mercado y la lista queda cerrada.</p>
    <label>Total pagado</label><input id="cc-v" inputmode="numeric" value="${Math.round(total)}">
    <div class="row"><div style="flex:1"><label>Fecha</label><input id="cc-f" type="date" value="${today()}"></div><div style="flex:1"><label>Pagado con</label><select id="cc-c">${opts(S.cuentas, null, 'Elegir cuenta')}</select></div></div>
    <label>Tienda / nota</label><input id="cc-d" value="${esc(L.nombre || 'Mercado')}">
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="cc-x">Cancelar</button><button type="button" class="btn acc" id="cc-ok">Registrar</button></div>`;
  $('#cc-x').onclick = () => $('#dlg').close();
  $('#cc-ok').onclick = async () => {
    const valor = Number($('#cc-v').value.replace(/[^\d]/g, '')), cuenta = +$('#cc-c').value;
    if (!valor || !cuenta) return toast('Falta el total o la cuenta');
    const [mov] = await q(sb.from('movimientos').insert({ tipo: 'gasto', valor, fecha: $('#cc-f').value, cuenta_id: cuenta, persona_id: byId(S.cuentas, cuenta)?.persona_id, categoria_id: cat?.id, descripcion: 'Mercado: ' + $('#cc-d').value, lista_id: L.id }).select());
    await q(sb.from('listas').update({ cerrada: true, movimiento_id: mov.id }).eq('id', L.id));
    for (const x of itemsDe(L.id)) { const pr = byId(S.productos, x.producto_id); if (pr && +pr.precio !== +x.precio && x.comprado) await sb.from('productos').update({ precio: x.precio }).eq('id', pr.id); }
    $('#dlg').close(); toast('Compra registrada en finanzas'); await loadBase(); await loadMes(); render();
  };
  $('#dlg').showModal();
}
function formProducto(p = {}) {
  const edit = !!p.id, F = $('#dlg-form');
  F.innerHTML = `<h3 style="margin-top:0">${edit ? 'Editar' : 'Nuevo'} producto</h3>
    <label>Nombre</label><input id="pp-n" value="${esc(p.nombre || '')}">
    <div class="row"><div style="flex:1"><label>Precio</label><input id="pp-p" inputmode="numeric" value="${p.precio ? Math.round(p.precio) : ''}"></div>
    <div style="flex:1"><label>Unidad</label><select id="pp-u">${['', 'und', 'lb', 'kg'].map(u => `<option value="${u}" ${p.unidad === u ? 'selected' : ''}>${u || 'empaque'}</option>`).join('')}</select></div></div>
    <label>Categoría</label><select id="pp-c">${CAT_MERCADO.map(c => `<option ${p.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Tienda</label><input id="pp-t" list="dl-t" value="${esc(p.tienda || '')}"><datalist id="dl-t">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
    <label>Comparar con (mismo texto en productos equivalentes)</label><input id="pp-g" value="${esc(p.grupo || '')}" placeholder="Ej: arroz 1 kg">
    <div class="row between" style="margin-top:14px">${edit ? '<button type="button" class="btn danger" id="pp-del">Borrar</button>' : '<span></span>'}
    <div class="row"><button type="button" class="btn" id="pp-x">Cancelar</button><button type="button" class="btn primary" id="pp-ok">Guardar</button></div></div>`;
  $('#pp-x').onclick = () => $('#dlg').close();
  if (edit) $('#pp-del').onclick = async () => { if (!confirm('¿Borrar este producto?')) return; await q(sb.from('productos').delete().eq('id', p.id)); $('#dlg').close(); await loadBase(); render(); };
  $('#pp-ok').onclick = async () => {
    const tienda = $('#pp-t').value.trim();
    const row = { nombre: $('#pp-n').value.trim(), precio: Number($('#pp-p').value.replace(/[^\d]/g, '')) || 0, unidad: $('#pp-u').value, categoria: $('#pp-c').value, tienda, grupo: $('#pp-g').value.trim(), actualizado: new Date().toISOString() };
    if (!row.nombre) return toast('Falta el nombre');
    if (tienda && !S.tiendas.some(t => t.nombre.toLowerCase() === tienda.toLowerCase())) await q(sb.from('tiendas').upsert({ id: tienda.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-'), nombre: tienda }));
    if (edit) await q(sb.from('productos').update(row).eq('id', p.id)); else await q(sb.from('productos').insert({ id: 'p' + Date.now().toString(36), ...row }));
    $('#dlg').close(); toast('Guardado'); await loadBase(); render();
  };
  $('#dlg').showModal();
}

// ---------- Deudas ----------
function vDeudas(v) {
  const act = S.deudas.filter(d => d.activa);
  const hogar = act.filter(d => d.ambito !== 'empresa').sort((a, b) => (+b.tasa_ea || 0) - (+a.tasa_ea || 0));
  const emp = act.filter(d => d.ambito === 'empresa');
  const sum = (a, k) => a.reduce((s, d) => s + (+d[k] || 0), 0);
  const tabla = arr => `<table><tr><th>Deuda</th><th class="r">Saldo</th><th class="r">Cuota</th><th class="r">Tasa</th></tr>${arr.map(d => `<tr data-d="${d.id}"><td>${esc(d.nombre)}<div class="small muted">${esc(nom(S.personas, d.persona_id))}${d.dia_pago ? ' · día ' + d.dia_pago : ''}</div></td><td class="r">${fmt(d.saldo)}</td><td class="r">${fmt(d.cuota)}</td><td class="r">${d.tasa_ea ? (+d.tasa_ea).toFixed(1) + '%' : '—'}</td></tr>`).join('')}</table>`;
  v.innerHTML = `<div class="grid" style="margin-bottom:12px"><div class="kpi"><div class="l">Deuda del hogar</div><div class="v neg">${fmt(sum(hogar, 'saldo'))}</div></div><div class="kpi"><div class="l">Cuotas al mes</div><div class="v">${fmt(sum(hogar, 'cuota'))}</div></div></div>
  <div class="card"><h3>Hogar (de la más cara a la más barata)</h3>${tabla(hogar)}<p class="small muted">Toca una deuda para actualizar su saldo. Todo abono extra va primero a la de mayor tasa.</p></div>
  <div class="card"><h3>Empresa</h3>${tabla(emp)}</div>
  <button class="btn" id="nd">Agregar deuda</button>`;
  v.querySelectorAll('[data-d]').forEach(r => r.onclick = () => formDeuda(byId(S.deudas, r.dataset.d)));
  $('#nd').onclick = () => formDeuda();
}
function formDeuda(d = {}) {
  const F = $('#dlg-form'), edit = !!d.id;
  F.innerHTML = `<h3 style="margin-top:0">${edit ? 'Actualizar' : 'Nueva'} deuda</h3>
  <label>Nombre</label><input id="dd-n" value="${esc(d.nombre || '')}">
  <div class="row"><div style="flex:1"><label>Saldo</label><input id="dd-s" inputmode="numeric" value="${d.saldo ? Math.round(d.saldo) : ''}"></div><div style="flex:1"><label>Cuota</label><input id="dd-c" inputmode="numeric" value="${d.cuota ? Math.round(d.cuota) : ''}"></div></div>
  <div class="row"><div style="flex:1"><label>Tasa EA %</label><input id="dd-t" inputmode="decimal" value="${d.tasa_ea ?? ''}"></div><div style="flex:1"><label>Día de pago</label><input id="dd-d" inputmode="numeric" value="${d.dia_pago ?? ''}"></div></div>
  <div class="row"><div style="flex:1"><label>Titular</label><select id="dd-p">${opts(S.personas, d.persona_id, '—')}</select></div><div style="flex:1"><label>Bolsillo</label><select id="dd-a">${Object.entries(AMBITOS).map(([k, n]) => `<option value="${k}" ${(d.ambito || 'hogar') === k ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
  <label>Nota</label><input id="dd-o" value="${esc(d.nota || '')}">
  <div class="row between" style="margin-top:14px">${edit ? '<button type="button" class="btn danger" id="dd-fin">Marcar pagada</button>' : '<span></span>'}<div class="row"><button type="button" class="btn" id="dd-x">Cancelar</button><button type="button" class="btn primary" id="dd-ok">Guardar</button></div></div>`;
  const num = id => { const x = $(id).value.replace(',', '.').replace(/[^\d.]/g, ''); return x === '' ? null : Number(x); };
  $('#dd-x').onclick = () => $('#dlg').close();
  if (edit) $('#dd-fin').onclick = async () => { await q(sb.from('deudas').update({ activa: false, saldo: 0 }).eq('id', d.id)); await q(sb.from('obligaciones').update({ activa: false }).eq('deuda_id', d.id)); $('#dlg').close(); toast('¡Deuda saldada!'); await loadBase(); render(); };
  $('#dd-ok').onclick = async () => {
    const row = { nombre: $('#dd-n').value.trim(), saldo: num('#dd-s') || 0, cuota: num('#dd-c') || 0, tasa_ea: num('#dd-t'), dia_pago: num('#dd-d'), persona_id: +$('#dd-p').value || null, ambito: $('#dd-a').value, nota: $('#dd-o').value, actualizado: today() };
    if (!row.nombre) return toast('Falta el nombre');
    if (edit) await q(sb.from('deudas').update(row).eq('id', d.id)); else await q(sb.from('deudas').insert(row));
    $('#dlg').close(); toast('Guardado'); await loadBase(); render();
  };
  $('#dlg').showModal();
}

// ---------- Más ----------
function vMas(v) {
  const gastos = S.categorias.filter(c => c.tipo === 'gasto');
  v.innerHTML = `
  <div class="card"><h3>Obligaciones fijas del mes</h3><div class="list">${S.obligaciones.filter(o => o.activa).map(o => `<div class="it" data-o="${o.id}"><div><div class="t">${esc(o.nombre)}</div><div class="s">${o.dia ? 'día ' + o.dia + ' · ' : ''}${esc(nom(S.categorias, o.categoria_id))}</div></div><b>${fmt(o.valor)}</b></div>`).join('')}</div>
  <p class="small muted">Total: ${fmt(S.obligaciones.filter(o => o.activa).reduce((s, o) => s + +o.valor, 0))}</p><button class="btn" id="no">Agregar obligación</button></div>
  <div class="card"><h3>Topes por categoría</h3>${gastos.map(c => `<div class="row between" style="margin:6px 0"><span>${esc(c.nombre)}</span><input style="width:130px" inputmode="numeric" data-tope="${c.id}" value="${c.tope ? Math.round(c.tope) : ''}" placeholder="Sin tope"></div>`).join('')}</div>
  <div class="card"><h3>Cuentas y saldos iniciales</h3><p class="small muted" style="margin-top:-6px">Toca una cuenta para poner cuánto tenía el día que empezaron a registrar. Desde ahí la app calcula el saldo sola.</p><div class="list">${S.cuentas.map(c => `<div class="it" data-cu="${c.id}"><div><div class="t">${esc(c.nombre)}</div><div class="s">${esc(nom(S.personas, c.persona_id))} · ${c.tipo}${c.fecha_inicial ? ' · desde ' + c.fecha_inicial : ''}</div></div><b>${c.fecha_inicial ? fmt((c.tipo === 'tarjeta' || c.tipo === 'credito') ? -saldoCuenta(c) : saldoCuenta(c)) : '<span class="muted small">Sin saldo</span>'}</b></div>`).join('')}</div><button class="btn" id="nc">Agregar cuenta</button></div>
  <div class="card row wrap"><button class="btn" id="csv">Descargar movimientos del mes (CSV)</button><button class="btn danger" id="out">Cerrar sesión</button></div>`;
  v.querySelectorAll('[data-tope]').forEach(i => i.onchange = async () => { const t = Number(i.value.replace(/[^\d]/g, '')) || null; await q(sb.from('categorias').update({ tope: t }).eq('id', i.dataset.tope)); byId(S.categorias, i.dataset.tope).tope = t; toast('Tope guardado'); });
  v.querySelectorAll('[data-o]').forEach(el => el.onclick = () => formOblig(byId(S.obligaciones, el.dataset.o)));
  $('#no').onclick = () => formOblig();
  v.querySelectorAll('[data-cu]').forEach(el => el.onclick = () => formSaldo(byId(S.cuentas, el.dataset.cu)));
  $('#nc').onclick = async () => {
    const n = prompt('Nombre de la cuenta (ej: Daviplata Ángela)'); if (!n) return;
    const tipo = prompt('Tipo: ahorros, tarjeta, efectivo, billetera o credito', 'ahorros'); if (!tipo) return;
    const per = prompt('¿De quién es? Escribe ' + S.personas.map(p => p.nombre).join(' o ')) || '';
    const pid = S.personas.find(p => p.nombre.toLowerCase().startsWith(per.trim().toLowerCase().slice(0, 3)))?.id || null;
    await q(sb.from('cuentas').insert({ nombre: n, tipo: tipo.trim().toLowerCase(), persona_id: pid })); await loadBase(); render();
  };
  $('#csv').onclick = () => {
    const rows = [['fecha', 'tipo', 'valor', 'cuenta', 'destino', 'persona', 'categoria', 'ambito', 'descripcion']].concat(S.movs.map(x => [x.fecha, x.tipo, x.valor, nom(S.cuentas, x.cuenta_id), nom(S.cuentas, x.cuenta_destino_id), nom(S.personas, x.persona_id), nom(S.categorias, x.categoria_id), x.ambito, x.descripcion || '']));
    const csv = rows.map(r => r.map(c => `"${String(c).replace(/"/g, '""')}"`).join(';')).join('\n');
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['\ufeff' + csv], { type: 'text/csv' })); a.download = `movimientos-${S.mes}.csv`; a.click();
  };
  $('#out').onclick = async () => { await sb.auth.signOut(); location.reload(); };
}
function formSaldo(c) {
  const F = $('#dlg-form'), deuda = c.tipo === 'tarjeta' || c.tipo === 'credito';
  F.innerHTML = `<h3 style="margin-top:0">${esc(c.nombre)}</h3>
  <p class="small muted">${deuda ? 'Escribe cuánto se debe hoy en esta tarjeta (deuda a la fecha).' : 'Escribe cuánta plata hay hoy en esta cuenta. Lo que ya está en este saldo (por ejemplo la prima) no se registra otra vez como ingreso.'}</p>
  <label>${deuda ? 'Deuda a la fecha' : 'Saldo actual'}</label><input id="si-v" inputmode="numeric" value="${c.fecha_inicial ? Math.round(Math.abs(c.saldo_inicial)) : ''}">
  <label>Fecha de ese saldo</label><input id="si-f" type="date" value="${c.fecha_inicial || today()}">
  <div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="si-x">Cancelar</button><button type="button" class="btn primary" id="si-ok">Guardar</button></div>`;
  $('#si-x').onclick = () => $('#dlg').close();
  $('#si-ok').onclick = async () => {
    const v = Number($('#si-v').value.replace(/[^\d]/g, '')) || 0;
    await q(sb.from('cuentas').update({ saldo_inicial: deuda ? -v : v, fecha_inicial: $('#si-f').value }).eq('id', c.id));
    $('#dlg').close(); toast('Saldo guardado'); await loadBase(); await loadMes(); render();
  };
  $('#dlg').showModal();
}
function formOblig(o = {}) {
  const F = $('#dlg-form'), edit = !!o.id;
  F.innerHTML = `<h3 style="margin-top:0">${edit ? 'Editar' : 'Nueva'} obligación</h3>
  <label>Nombre</label><input id="ob-n" value="${esc(o.nombre || '')}">
  <div class="row"><div style="flex:1"><label>Valor</label><input id="ob-v" inputmode="numeric" value="${o.valor ? Math.round(o.valor) : ''}"></div><div style="flex:1"><label>Día</label><input id="ob-d" inputmode="numeric" value="${o.dia ?? ''}"></div></div>
  <label>Categoría</label><select id="ob-c">${opts(S.categorias.filter(c => c.tipo === 'gasto'), o.categoria_id)}</select>
  <label>Se paga normalmente desde</label><select id="ob-cu">${opts(S.cuentas, o.cuenta_id, '—')}</select>
  <div class="row between" style="margin-top:14px">${edit ? '<button type="button" class="btn danger" id="ob-del">Quitar</button>' : '<span></span>'}<div class="row"><button type="button" class="btn" id="ob-x">Cancelar</button><button type="button" class="btn primary" id="ob-ok">Guardar</button></div></div>`;
  $('#ob-x').onclick = () => $('#dlg').close();
  if (edit) $('#ob-del').onclick = async () => { await q(sb.from('obligaciones').update({ activa: false }).eq('id', o.id)); $('#dlg').close(); await loadBase(); render(); };
  $('#ob-ok').onclick = async () => {
    const row = { nombre: $('#ob-n').value.trim(), valor: Number($('#ob-v').value.replace(/[^\d]/g, '')) || 0, dia: Number($('#ob-d').value) || null, categoria_id: +$('#ob-c').value, cuenta_id: +$('#ob-cu').value || null };
    if (!row.nombre || !row.valor) return toast('Falta nombre o valor');
    if (edit) await q(sb.from('obligaciones').update(row).eq('id', o.id)); else await q(sb.from('obligaciones').insert(row));
    $('#dlg').close(); toast('Guardado'); await loadBase(); render();
  };
  $('#dlg').showModal();
}

sb.auth.onAuthStateChange((ev) => { if (ev === 'SIGNED_OUT') showLogin(); });
boot();

// ---------- Actualizar: jalar hacia abajo y al volver a la app ----------
let _refreshing = false;
async function refrescar() {
  if (_refreshing || $('#app').classList.contains('hidden') || $('#dlg').open) return;
  _refreshing = true; $('#ptr').classList.add('on'); $('#ptr').textContent = 'Actualizando…';
  try {
    navigator.serviceWorker?.getRegistration().then(r => r?.update());
    await loadBase(); await loadMes(); render();
  } finally { _refreshing = false; setTimeout(() => { $('#ptr').classList.remove('on', 'ready'); $('#ptr').style.height = '0px'; }, 300); }
}
(() => {
  const ind = document.createElement('div'); ind.id = 'ptr'; document.body.prepend(ind);
  let y0 = null, dist = 0;
  addEventListener('touchstart', e => { y0 = (scrollY <= 0 && !$('#dlg').open) ? e.touches[0].clientY : null; dist = 0; }, { passive: true });
  addEventListener('touchmove', e => {
    if (y0 == null || _refreshing) return;
    dist = Math.max(0, e.touches[0].clientY - y0);
    ind.style.height = Math.min(70, dist / 2) + 'px';
    ind.textContent = dist > 120 ? 'Suelta para actualizar' : 'Jala para actualizar';
    ind.classList.toggle('ready', dist > 120);
  }, { passive: true });
  addEventListener('touchend', () => { if (y0 == null) return; y0 = null; if (dist > 120) { ind.style.height = '44px'; refrescar(); } else ind.style.height = '0px'; });
  let oculto = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden) oculto = Date.now(); else if (oculto && Date.now() - oculto > 60000) refrescar(); });
})();
