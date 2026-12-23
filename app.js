// Hogar: finanzas + mercado. Datos en Supabase, compartidos por los miembros del hogar.
const SB_URL = 'https://pkcdwlynmmkdkaxlwjil.supabase.co';
const SB_KEY = 'sb_publishable_BLhFC6mWv1XHqAjx30c6SA_05Of-omh';
const sb = supabase.createClient(SB_URL, SB_KEY);

const $ = (s, el = document) => el.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const precioTxt = n => +n ? fmt(n) : '<span class="chip up">sin precio aún</span>';
const fmt = n => '$' + Math.round(Number(n) || 0).toLocaleString('es-CO');
const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 6e4).toISOString().slice(0, 10);
const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const CAT_MERCADO = ['Frutas y verduras', 'Despensa', 'Proteínas vegetales', 'Panes sin gluten', 'Panadería y preparados', 'Enlatados y salsas', 'Congelados', 'Snacks y dulces', 'Lácteos', 'Aseo personal', 'Aseo hogar', 'Desechables'];
const TIPOS = { gasto: 'Gasto', ingreso: 'Ingreso', retiro: 'Retiro efectivo', transferencia: 'Transferencia', ahorro: 'Ahorro' };
const AMBITOS = { hogar: 'Casa (gastos del hogar)', catalogo: 'Catálogo de Ángela', empresa: 'Empresa' };
const HORMIGA = 20000;

const S = {
  tab: localStorage.getItem('h-tab') || 'inicio', detalle: !!localStorage.getItem('h-det'), tienda: false,
  mes: today().slice(0, 7),
  personas: [], cuentas: [], categorias: [], deudas: [], obligaciones: [],
  movs: [], movsPrev: [],
  tiendas: [], productos: [], listas: [], items: [],
  listaId: localStorage.getItem('h-lista'), mTab: 'lista', fCat: '', fTienda: '', fBus: '',
  filtro: { persona: '', cuenta: '', tipo: '', q: '' },
};

function toast(msg, undo) {
  // Con una ventana abierta, el aviso va dentro de ella: si no, queda tapado y no se ve.
  const t = $('#toast'), casa = $('#dlg').open ? $('#dlg') : document.body; if (t.parentNode !== casa) casa.appendChild(t);
  t.innerHTML = esc(msg) + (undo ? ' <button class="btn sm" id="t-undo" style="margin-left:8px">Deshacer</button>' : '');
  t.classList.remove('hidden'); clearTimeout(t._h); t._h = setTimeout(() => t.classList.add('hidden'), undo ? 6000 : 2600);
  if (undo) $('#t-undo').onclick = async () => { t.classList.add('hidden'); await undo(); };
}
// Avisa qué falta y lleva al campo, marcado en rojo hasta que lo llenen.
function falta(sel, msg) {
  const c = $(sel); c.classList.add('falta'); c.addEventListener('input', () => c.classList.remove('falta'), { once: true });
  c.scrollIntoView({ block: 'center' }); toast(msg);
}
async function q(p) { const { data, error } = await p; if (error) { toast('Error: ' + error.message); throw error; } return data; }
const byId = (arr, id) => arr.find(x => x.id == id);
const nom = (arr, id) => byId(arr, id)?.nombre || '';
function mesRango(m) { const [y, mo] = m.split('-').map(Number); const fin = new Date(y, mo, 0).getDate(); return [`${m}-01`, `${m}-${String(fin).padStart(2, '0')}`]; }
function mesMover(m, d) { let [y, mo] = m.split('-').map(Number); mo += d; while (mo < 1) { mo += 12; y--; } while (mo > 12) { mo -= 12; y++; } return `${y}-${String(mo).padStart(2, '0')}`; }

// ---------- Auth ----------
async function boot() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) return showLogin();
  const miembro = await sb.from('miembros').select('*');
  S.email = session.user.email.toLowerCase();
  S.yoNombre = (miembro.data || []).find(m => m.email.toLowerCase() === S.email)?.persona;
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
  const hoyW = new Date().toISOString().slice(0, 10);
  S.web = ((await sb.from('precios_web').select('*').not('precio', 'is', null)).data || []).filter(w => (!w.vence || w.vence >= hoyW) && !esCarne(w.nombre_web));
  if (!S.listaId || !byId(S.listas, S.listaId)) S.listaId = S.listas[0]?.id;
  S.yo = S.personas.find(p => p.nombre === S.yoNombre) || null;
  if (S.movs) calcDiezmo();
}
async function loadMes() {
  const [a, b] = mesRango(S.mes), [pa, pb] = mesRango(mesMover(S.mes, -1));
  [S.movs, S.movsPrev, S.allMovs, S.abonos] = await Promise.all([
    q(sb.from('movimientos').select('*').gte('fecha', a).lte('fecha', b).order('fecha', { ascending: false }).order('id', { ascending: false })),
    q(sb.from('movimientos').select('tipo,valor,categoria_id,ambito').gte('fecha', pa).lte('fecha', pb)),
    q(sb.from('movimientos').select('id,tipo,valor,fecha,cuenta_id,cuenta_destino_id,descripcion,categoria_id,persona_id').order('id', { ascending: false }).limit(2000)),
    q(sb.from('movimientos').select('deuda_id,valor,fecha').not('deuda_id', 'is', null).order('fecha').order('id')),
  ]);
  calcDiezmo();
}
// Diezmo: se entrega el primer sábado del mes con el 10% de lo que entró el mes anterior (sin transferencias ni ventas de catálogo/empresa), menos lo ya dado este mes con "Pagar".
function calcDiezmo() {
  const o = S.obligaciones.find(x => x.activa && /^diezmo/i.test(x.nombre)); if (!o) return;
  const suma = arr => (arr || []).filter(x => x.tipo === 'ingreso' && (x.ambito || 'hogar') === 'hogar').reduce((s, x) => s + +x.valor, 0);
  const ing = suma(S.movsPrev), ingAct = suma(S.movs);
  const dado = S.movs.filter(x => x.obligacion_id === o.id).reduce((s, x) => s + +x.valor, 0);
  o.valor = Math.max(0, Math.round(ing * 0.1) - dado);
  S.diezmo = { id: o.id, ing, dado, total: Math.round(ing * 0.1), prox: Math.round(ingAct * 0.1) };
}

// ---------- Navegación ----------
document.querySelectorAll('nav button').forEach(b => b.onclick = () => { S.tab = b.dataset.tab; localStorage.setItem('h-tab', S.tab); render(); scrollTo(0, 0); });
$('#m-prev').onclick = async () => { S.mes = mesMover(S.mes, -1); await loadMes(); render(); };
$('#m-next').onclick = async () => { S.mes = mesMover(S.mes, 1); await loadMes(); render(); };
function ir(tab) { S.tab = tab; localStorage.setItem('h-tab', tab); render(); scrollTo(0, 0); }
$('#view').addEventListener('click', e => { const b = e.target.closest('[data-ir]'); if (b) ir(b.dataset.ir); });
$('#fab').onclick = () => S.tab === 'mercado' ? formProducto() : formRapido({ tipo: 'gasto' });

function render() {
  document.querySelectorAll('nav button').forEach(b => b.classList.toggle('on', b.dataset.tab === ({ como: 'inicio', movs: 'inicio', ia: 'inicio' }[S.tab] || S.tab)));
  const [y, m] = S.mes.split('-');
  $('#m-label').textContent = `${MESES[+m - 1]} ${y}`;
  $('#fab').textContent = S.tab === 'mercado' ? '+ Producto nuevo' : '+ Gasté';
  $('#fab').classList.toggle('hidden', ['mas', 'deudas', 'como', 'ia'].includes(S.tab));
  const na = alertas(); document.querySelector('nav [data-tab=inicio]').classList.toggle('dot', !!(na.atras.length + na.hoy.length));
  $('header').classList.toggle('hidden', !['inicio', 'movs'].includes(S.tab));
  const v = $('#view');
  ({ inicio: vInicio, como: vComo, movs: vMovs, mercado: vMercado, deudas: vDeudas, mas: vMas, ia: vIA })[S.tab](v);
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
const ICONOS = { 'Mercado': '🛒', 'Transporte y gasolina': '⛽', 'Domicilios y restaurantes': '🍔', 'Café y snacks': '☕', 'Salud': '💊', 'Servicios públicos': '💡', 'Hogar y mantenimiento': '🏠', 'Ropa y calzado': '👕', 'Educación Samuel': '🎒', 'Diezmo': '⛪', 'Ofrendas y primicias': '🙏', 'Deudas y tarjetas': '💳', 'Mascota': '🐶', 'Ocio': '🎉', 'Familia': '👨‍👩‍👦', 'Suscripciones': '📺', 'Seguros': '🛡️', 'Vivienda': '🔑', 'Impuestos': '🧾', 'Proveedores catálogo': '📦', 'Empresa': '💼', 'Apartamento Los Árboles': '🏢', 'Otros': '➕',
  'Sueldo': '💼', 'Comisiones': '📈', 'Prima y bonos': '🎁', 'Arriendo Los Árboles': '🏢', 'Ventas catálogo': '📦', 'Ventas Be Cosmetics': '💄', 'Otras ventas': '🛍️', 'Otros ingresos': '➕' };
const ico = c => ICONOS[c?.nombre] || '•';
const CAT_FACIL = ['Mercado', 'Transporte y gasolina', 'Domicilios y restaurantes', 'Café y snacks', 'Salud', 'Hogar y mantenimiento', 'Servicios públicos', 'Ropa y calzado', 'Ofrendas y primicias', 'Proveedores catálogo'];
function frecuentes() {
  const g = {};
  (S.allMovs || []).filter(x => x.tipo === 'gasto' && x.descripcion && (!S.yo || x.persona_id === S.yo.id)).forEach(x => {
    const k = x.descripcion.trim().toLowerCase(); (g[k] ||= { n: 0, x }).n++;
  });
  return Object.values(g).filter(o => o.n >= 2).sort((a, b) => b.n - a.n).slice(0, 4).map(o => o.x);
}
function quickHTML() {
  const fr = frecuentes();
  return `<div class="quick big">
    <button class="btn acc" data-r="gasto">🛍️<span>Gasté</span></button>
    <button class="btn primary" data-r="ingreso">💰<span>Me entró plata</span></button>
    <button class="btn" data-r="retiro">🏧<span>Saqué del cajero</span></button>
    <button class="btn" data-r="transferencia">🔁<span>Pasé plata entre cuentas</span></button>
  </div>${fr.length ? `<div class="card"><h3>Lo de siempre (un toque)</h3><div class="chips">${fr.map(x => `<button class="btn" data-fr="${x.id}">${ico(byId(S.categorias, x.categoria_id))} ${esc(x.descripcion)} · ${fmt(x.valor)}</button>`).join('')}</div></div>` : ''}`;
}
function bindQuick(v) {
  v.querySelectorAll('[data-r]').forEach(b => b.onclick = () => b.dataset.r === 'transferencia' ? formMov({ tipo: 'transferencia' }) : formRapido({ tipo: b.dataset.r }));
  v.querySelectorAll('[data-fr]').forEach(b => b.onclick = () => { const x = S.allMovs.find(m => m.id == b.dataset.fr); formRapido({ tipo: 'gasto', valor: x.valor, categoria_id: x.categoria_id, cuenta_id: x.cuenta_id, descripcion: x.descripcion }); });
}
function misCuentas(soloDinero) {
  const base = S.cuentas.filter(c => c.activa !== false && (!soloDinero || (c.tipo !== 'tarjeta' && c.tipo !== 'credito')));
  const mias = S.yo ? base.filter(c => c.persona_id === S.yo.id) : base;
  return { mias, otras: base.filter(c => !mias.includes(c)) };
}
// Registro en 3 toques
function formRapido(m) {
  const d = { fecha: today(), ambito: 'hogar', ...m };
  const F = $('#dlg-form');
  const tipo = d.tipo;
  const cats = tipo === 'ingreso' ? S.categorias.filter(c => c.tipo === 'ingreso') : CAT_FACIL.map(n => S.categorias.find(c => c.nombre === n && c.tipo === 'gasto')).filter(Boolean);
  const titulo = { gasto: '¿Cuánto gastaste?', ingreso: '¿Cuánta plata entró?', retiro: '¿Cuánto sacaste del cajero?' }[tipo];
  let verOtras = false;
  const draw = () => {
    const { mias, otras } = misCuentas(tipo !== 'gasto');
    const lista = verOtras ? [...mias, ...otras] : mias;
    const pregunta = { gasto: '¿Con qué pagaste?', ingreso: '¿A qué cuenta entró?', retiro: '¿De qué cuenta sacaste?' }[tipo];
    F.innerHTML = `<h3 style="margin-top:0">${titulo}</h3>
      <input id="fr-v" class="valor-grande" inputmode="numeric" placeholder="$0" value="${d.valor ? fmt(d.valor) : ''}">
      ${tipo === 'retiro' ? '' : `<label>${tipo === 'ingreso' ? '¿De qué es?' : '¿En qué?'}</label><div class="iconos">${cats.map(c => `<button type="button" class="ic ${c.id == d.categoria_id ? 'on' : ''}" data-c="${c.id}"><span>${ico(c)}</span>${esc(c.nombre.replace('Transporte y gasolina', 'Gasolina y transporte').replace('Domicilios y restaurantes', 'Comida afuera').replace('Hogar y mantenimiento', 'Cosas de la casa').replace('Proveedores catálogo', 'Pago catálogo'))}</button>`).join('')}${tipo === 'gasto' ? '<button type="button" class="ic" id="fr-otra"><span>➕</span>Otra</button>' : ''}</div>`}
      <label>${pregunta}</label><div class="chips">${lista.map(c => `<button type="button" class="btn ${c.id == d.cuenta_id ? 'on' : ''}" data-cu="${c.id}">${esc(c.nombre)}</button>`).join('')}${!verOtras && otras.length ? '<button type="button" class="btn ghost" id="fr-mas">Otras cuentas…</button>' : ''}</div>
      <label>Nota (opcional)</label><input id="fr-d" value="${esc(d.descripcion || '')}" placeholder="${tipo === 'gasto' ? 'Ej: D1, tanqueada' : tipo === 'ingreso' ? 'Ej: quincena' : ''}">
      <div class="row between" style="margin-top:16px"><button type="button" class="btn ghost" id="fr-full">Más opciones</button>
      <div class="row"><button type="button" class="btn" id="fr-x">Cancelar</button><button type="button" class="btn primary grande" id="fr-ok">Guardar</button></div></div>`;
    const vIn = $('#fr-v');
    vIn.oninput = () => { const n = Number(vIn.value.replace(/[^\d]/g, '')); d.valor = n || null; vIn.value = n ? fmt(n) : ''; };
    F.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { d.categoria_id = +b.dataset.c; F.querySelectorAll('[data-c]').forEach(x => x.classList.toggle('on', x === b)); });
    F.querySelectorAll('[data-cu]').forEach(b => b.onclick = () => { d.cuenta_id = +b.dataset.cu; F.querySelectorAll('[data-cu]').forEach(x => x.classList.toggle('on', x === b)); });
    if ($('#fr-mas')) $('#fr-mas').onclick = () => { d.descripcion = $('#fr-d').value; verOtras = true; draw(); };
    if ($('#fr-otra')) $('#fr-otra').onclick = () => { d.descripcion = $('#fr-d').value; $('#dlg').close(); formMov(d); };
    $('#fr-full').onclick = () => { d.descripcion = $('#fr-d').value; $('#dlg').close(); formMov(d); };
    $('#fr-x').onclick = () => $('#dlg').close();
    $('#fr-ok').onclick = guardar;
    if (!d.valor) setTimeout(() => vIn.focus(), 50);
  };
  const guardar = async () => {
    d.descripcion = $('#fr-d').value.trim();
    if (!d.valor) return toast('Escribe el valor');
    if (tipo !== 'retiro' && !d.categoria_id) return toast(tipo === 'ingreso' ? 'Toca de qué es la plata' : 'Toca en qué gastaste');
    if (!d.cuenta_id) return toast('Toca la cuenta');
    const cuenta = byId(S.cuentas, d.cuenta_id);
    const row = { tipo, valor: d.valor, fecha: d.fecha, cuenta_id: d.cuenta_id, categoria_id: tipo === 'retiro' ? null : d.categoria_id, persona_id: (tipo === 'ingreso' ? (cuenta?.persona_id || S.yo?.id) : (S.yo?.id || cuenta?.persona_id)) || null, ambito: byId(S.categorias, d.categoria_id)?.nombre?.includes('catálogo') ? 'catalogo' : byId(S.categorias, d.categoria_id)?.nombre?.includes('Be Cosmetics') ? 'empresa' : 'hogar', descripcion: d.descripcion || null };
    if (tipo === 'retiro') { const ef = S.cuentas.find(c => c.tipo === 'efectivo' && c.persona_id === (cuenta?.persona_id || S.yo?.id)); if (!ef) return toast('No hay cuenta de efectivo'); row.cuenta_destino_id = ef.id; }
    const [nuevo] = await q(sb.from('movimientos').insert(row).select());
    $('#dlg').close();
    if (row.fecha.slice(0, 7) !== S.mes) S.mes = row.fecha.slice(0, 7);
    await loadMes(); render();
    toast(tipo === 'ingreso' ? '¡Listo! Ingreso guardado ✓' : '¡Listo! Guardado ✓', async () => { await q(sb.from('movimientos').delete().eq('id', nuevo.id)); toast('Deshecho'); await loadMes(); render(); });
  };
  draw(); $('#dlg').showModal();
}
// Ventana sencilla para pedir datos (reemplaza las ventanitas del navegador)
function pedir(titulo, campos) {
  return new Promise(res => {
    const F = $('#dlg-form');
    F.innerHTML = `<h3 style="margin-top:0">${esc(titulo)}</h3>${campos.map((c, i) => `<label>${esc(c.label)}</label>${c.opciones ? `<select id="pd-${i}">${c.opciones.map(o => `<option value="${esc(o[0])}" ${o[0] == c.valor ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>` : `<input id="pd-${i}" ${c.num ? 'inputmode="numeric"' : ''} value="${esc(c.valor ?? '')}">`}`).join('')}
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="pd-x">Cancelar</button><button type="button" class="btn primary" id="pd-ok">Aceptar</button></div>`;
    $('#pd-x').onclick = () => { $('#dlg').close(); res(null); };
    $('#pd-ok').onclick = () => { const vals = campos.map((c, i) => $('#pd-' + i).value); $('#dlg').close(); res(vals); };
    $('#dlg').showModal();
  });
}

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
// Obligaciones del mes visible: cuáles están pagadas (con "Pagar" o adelantadas con pagada_hasta) y cuáles faltan.
function estadoOblig() {
  const pagadas = new Set([...S.movs.filter(x => x.obligacion_id).map(x => x.obligacion_id), ...S.obligaciones.filter(o => o.pagada_hasta && o.pagada_hasta >= mesRango(S.mes)[0]).map(o => o.id)]);
  const obl = S.obligaciones.filter(o => o.activa);
  if (S.diezmo) { pagadas.delete(S.diezmo.id); if (S.diezmo.total && !+byId(S.obligaciones, S.diezmo.id).valor) pagadas.add(S.diezmo.id); }
  const oblPend = obl.filter(o => !pagadas.has(o.id) && !(S.diezmo && o.id === S.diezmo.id && !S.diezmo.total));
  return { obl, pagadas, oblPend };
}
// Día del mes en que vence: el que tenga, o el primer sábado para el diezmo.
function diaVence(o) {
  if (o.dia) return o.dia;
  if (S.diezmo && o.id === S.diezmo.id) { const [y, m] = S.mes.split('-').map(Number); const w = new Date(y, m - 1, 1).getDay(); return 1 + (6 - w + 7) % 7; }
  return null;
}
// Alertas: pagos atrasados, que vencen hoy o en los próximos 3 días (solo en el mes actual).
function alertas() {
  if (S.mes !== today().slice(0, 7)) return { atras: [], hoy: [], pronto: [] };
  const d = new Date().getDate(), r = { atras: [], hoy: [], pronto: [] };
  estadoOblig().oblPend.forEach(o => { const v = diaVence(o); if (!v || !+o.valor) return; if (v < d) r.atras.push(o); else if (v === d) r.hoy.push(o); else if (v - d <= 3) r.pronto.push(o); });
  return r;
}
function alertasHTML() {
  const a = alertas(); if (!a.atras.length && !a.hoy.length && !a.pronto.length) return '';
  const fila = (o, et) => `<div class="it"><div><div class="t">${esc(o.nombre)}</div><div class="s">${et} · ${fmt(o.valor)}</div></div><div class="row" style="gap:6px"><button class="btn sm" data-pagar="${o.id}">Pagar</button><button class="btn sm ghost" data-yapague="${o.id}">Ya lo pagué</button></div></div>`;
  const d = new Date().getDate();
  return `<div class="card alerta ${a.atras.length ? 'mal' : ''}"><h3>🔔 ${a.atras.length ? `Tienen ${a.atras.length} pago${a.atras.length > 1 ? 's' : ''} atrasado${a.atras.length > 1 ? 's' : ''}` : a.hoy.length ? 'Hoy hay que pagar' : 'Se vienen pagos'}</h3><div class="list">
    ${a.atras.map(o => fila(o, `<b class="neg">Atrasado ${d - diaVence(o)} día${d - diaVence(o) > 1 ? 's' : ''}</b> (era el ${diaVence(o)})`)).join('')}
    ${a.hoy.map(o => fila(o, '<b class="gas">Vence hoy</b>')).join('')}
    ${a.pronto.map(o => fila(o, `Vence el ${diaVence(o)} (en ${diaVence(o) - d} día${diaVence(o) - d > 1 ? 's' : ''})`)).join('')}
  </div><p class="small muted" style="margin:6px 0 0">Si ya lo pagaron por fuera de la app, toquen "Ya lo pagué" y deja de avisar este mes.</p></div>`;
}
async function yaPague(id) {
  const o = byId(S.obligaciones, id), antes = o.pagada_hasta, fin = mesRango(S.mes)[1];
  await q(sb.from('obligaciones').update({ pagada_hasta: fin }).eq('id', id));
  o.pagada_hasta = fin; render();
  toast(`${o.nombre}: marcado como pagado ✓`, async () => { await q(sb.from('obligaciones').update({ pagada_hasta: antes }).eq('id', id)); o.pagada_hasta = antes; toast('Deshecho'); render(); });
}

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
  const { obl, pagadas, oblPend } = estadoOblig();
  const pendTotal = oblPend.reduce((s, o) => s + +o.valor, 0);
  const deudaTotal = S.deudas.filter(d => d.activa && d.ambito === 'hogar').reduce((s, d) => s + saldoDeuda(d), 0);

  const lect = [];
  if (t.ingreso) lect.push(`Van gastados ${Math.round(t.gasto / t.ingreso * 100)}% de los ingresos del mes.`);
  if (proy) lect.push(`A este ritmo el mes cierra con gastos de ${fmt(proy)}.`);
  const dispoCs = S.cuentas.filter(c => c.fecha_inicial && c.tipo !== 'tarjeta' && c.tipo !== 'credito');
  const base = dispoCs.length ? dispoCs.reduce((s, c) => s + saldoCuenta(c), 0) : null;
  if (pendTotal) lect.push(`Faltan ${oblPend.length} obligaciones por pagar: ${fmt(pendTotal)}.` + (base != null ? ` Con la plata disponible hoy (${fmt(base)}) quedarían ${fmt(base - pendTotal)}.` : ' Pon los saldos de las cuentas en Más → Cuentas para ver si alcanza.'));
  if (cats[0] && gCat[cats[0].id]) lect.push(`La categoría más pesada es ${cats[0].nombre} (${fmt(gCat[cats[0].id])}).`);
  if (hormiga.length) lect.push(`${hormiga.length} gastos hormiga suman ${fmt(hormiga.reduce((s, x) => s + +x.valor, 0))}.`);
  if (base != null && base - pendTotal < 0) lect.push('<b class="neg">Ojo: con lo que falta por pagar, el mes queda en rojo.</b>');

  const heroTxt = base != null
    ? `Tienen <b>${fmt(base)}</b> disponibles. Faltan por pagar <b>${fmt(pendTotal)}</b> este mes.` + (base - pendTotal >= 0 ? ` Les quedarían <b class="pos">${fmt(base - pendTotal)}</b>.` : ` <b class="neg">Faltan ${fmt(pendTotal - base)}.</b>`)
    : `Este mes van <b>${fmt(t.gasto)}</b> en gastos y <b>${fmt(t.ingreso)}</b> en ingresos.`;
  v.innerHTML = `<div class="hero">${S.yo ? `Hola, ${esc(S.yo.nombre)} 👋<br>` : ''}${heroTxt}</div><button class="btn ia-btn" data-ia>💬 Pregúntale a la app<span>¿En qué gastamos más? ¿Nos alcanza?</span></button><div class="atajos"><button class="btn" data-ir="como">📊 ¿Cómo vamos?</button><button class="btn" data-ir="movs">📋 Gastos e ingresos</button></div>` + alertasHTML() + preciosWebInicioHTML() + quickHTML() + `
  <button class="btn ver-mas" id="tdet">${S.detalle ? 'Ocultar detalle ▲' : 'Ver detalle del mes ▼'}</button>
  <div id="det" class="${S.detalle ? '' : 'hidden'}">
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
    return `<div class="it ${ok ? 'done' : ''}"><div><div class="t">${esc(o.nombre)}</div><div class="s">${o.dia ? 'día ' + o.dia + ' · ' : ''}${fmt(o.valor)}${S.diezmo && o.id === S.diezmo.id ? `<br>Primer sábado · 10% de ${fmt(S.diezmo.ing)} que entraron el mes pasado = ${fmt(S.diezmo.total)}${S.diezmo.dado ? ` · ya dado ${fmt(S.diezmo.dado)}` : ''}<br>Lo que va de este mes da ${fmt(S.diezmo.prox)} para el próximo` : ''}</div></div>${ok ? '<span class="chip cheap">Pagado</span>' : S.diezmo && o.id === S.diezmo.id && !S.diezmo.total ? '<span class="small muted">Sin ingresos el mes pasado</span>' : `<button class="btn sm" data-pagar="${o.id}">Pagar</button>`}</div>`;
  }).join('')}</div></div>
  <div class="card"><h3>Gasto por categoría</h3>${cats.length ? cats.map(c => {
    const g = gCat[c.id] || 0, tope = +c.tope || 0, p = tope ? Math.min(100, g / tope * 100) : 0;
    return `<div style="margin:8px 0"><div class="row between"><span>${esc(c.nombre)}</span><span>${fmt(g)}${tope ? ' <span class="muted small">/ ' + fmt(tope) + '</span>' : ''}</span></div>${tope ? `<div class="bar ${g > tope ? 'over' : ''}"><div style="width:${p}%"></div></div>` : ''}</div>`;
  }).join('') : '<p class="muted">Sin gastos todavía.</p>'}</div>
  <div class="card"><h3>Deuda del hogar</h3><div class="row between"><span>Saldo total</span><b class="neg">${fmt(deudaTotal)}</b></div><p class="small muted">Baja sola con cada pago (es un cálculo aproximado). Corríjanlo una vez al mes con el extracto en la pestaña Deudas.</p></div></div>`;
  bindIA(v);
  $('#tdet').onclick = () => { S.detalle = !S.detalle; localStorage.setItem('h-det', S.detalle ? '1' : ''); vInicio(v); };
  bindQuick(v);
  v.querySelectorAll('[data-yapague]').forEach(b => b.onclick = () => yaPague(b.dataset.yapague));
  v.querySelectorAll('[data-pagar]').forEach(b => b.onclick = () => {
    const o = byId(S.obligaciones, b.dataset.pagar);
    formMov({ tipo: 'gasto', valor: o.valor, categoria_id: o.categoria_id, cuenta_id: o.cuenta_id, descripcion: o.nombre, obligacion_id: o.id, deuda_id: o.deuda_id });
  });
}

// ---------- ¿Cómo vamos? ----------
async function loadHist() {
  const desde = mesRango(mesMover(today().slice(0, 7), -5))[0];
  S.hist = await q(sb.from('movimientos').select('tipo,valor,fecha,categoria_id').gte('fecha', desde).lte('fecha', today()));
  S.histKey = S.movs.length + '|' + today();
}
function barras(filas, color) { // filas: [{l, v, s?}] — barras horizontales simples
  const max = Math.max(1, ...filas.map(f => Math.abs(f.v)));
  return filas.map(f => `<div class="hb"><div class="row between"><span>${f.l}</span><b>${fmt(f.v)}</b></div><div class="bar"><div style="width:${Math.abs(f.v) / max * 100}%;background:${f.c || color}"></div></div>${f.s ? `<div class="small muted">${f.s}</div>` : ''}</div>`).join('');
}
function columnas(cols) { // cols: [{l, v}] — columnas por mes, verdes si positivo, rojas si negativo
  const max = Math.max(1, ...cols.map(c => Math.abs(c.v)));
  return `<div class="cols">${cols.map(c => `<div class="col" title="${fmt(c.v)}"><span class="small">${c.v ? (c.v < 0 ? '-' : '') + fmt(Math.abs(c.v) / 1000) + 'k' : '–'}</span><div class="pila"><div style="height:${Math.abs(c.v) / max * 100}%;background:${c.v < 0 ? 'var(--bad)' : c.c || 'var(--ok)'}"></div></div><span class="small muted">${c.l}</span></div>`).join('')}</div>`;
}
async function vComo(v) {
  if (!S.hist || S.histKey !== S.movs.length + '|' + today()) { v.innerHTML = '<p class="muted" style="padding:20px">Calculando…</p>'; await loadHist(); if (S.tab !== 'como') return; }
  const hoy = today(), mAct = hoy.slice(0, 7), d = +hoy.slice(8), mAnt = mesMover(mAct, -1);
  const meses = [5, 4, 3, 2, 1, 0].map(i => mesMover(mAct, -i));
  const porMes = {}; meses.forEach(m => porMes[m] = { ingreso: 0, gasto: 0, ahorro: 0, gastoHastaHoy: 0 });
  const gCat = {}, gCatAnt = {};
  S.hist.forEach(x => {
    const m = x.fecha.slice(0, 7), t = porMes[m]; if (!t || t[x.tipo] == null) return;
    t[x.tipo] += +x.valor;
    if (x.tipo === 'gasto') {
      if (+x.fecha.slice(8) <= d) t.gastoHastaHoy += +x.valor;
      if (m === mAct) gCat[x.categoria_id] = (gCat[x.categoria_id] || 0) + +x.valor;
      if (m === mAnt) gCatAnt[x.categoria_id] = (gCatAnt[x.categoria_id] || 0) + +x.valor;
    }
  });
  const A = porMes[mAct], B = porMes[mAnt], nom3 = m => MESES[+m.slice(5) - 1].slice(0, 3);
  const libre = m => porMes[m].ingreso - porMes[m].gasto - porMes[m].ahorro;
  const diasMes = new Date(+mAct.slice(0, 4), +mAct.slice(5), 0).getDate();
  const proy = d > 3 ? A.gasto / d * diasMes : null;
  const conDatos = meses.filter(m => porMes[m].ingreso || porMes[m].gasto);
  const ahorroTot = meses.reduce((s, m) => s + porMes[m].ahorro, 0);

  // Semáforo en palabras sencillas
  let estado, frases = [];
  const { oblPend } = S.mes === mAct ? estadoOblig() : { oblPend: [] };
  const falta = oblPend.reduce((s, o) => s + +o.valor, 0);
  const quedaria = A.ingreso - A.gasto - A.ahorro - falta;
  if (!A.ingreso && !A.gasto) estado = ['gris', '🤔', 'Todavía no hay datos de este mes'];
  else if (quedaria < 0) estado = ['mal', '🔴', 'Vamos mal: este mes no alcanza'];
  else if (B.gastoHastaHoy && A.gasto > B.gastoHastaHoy * 1.1) estado = ['regular', '🟡', 'Ojo: estamos gastando más que el mes pasado'];
  else estado = ['bien', '🟢', 'Vamos bien'];
  if (B.gastoHastaHoy) { const p = pct(A.gasto, B.gastoHastaHoy); frases.push(Math.abs(p) < 3 ? 'Llevan gastado lo mismo que el mes pasado a esta fecha.' : `A esta fecha llevan gastado ${Math.abs(p)}% ${p > 0 ? 'más' : 'menos'} que el mes pasado (${fmt(A.gasto)} contra ${fmt(B.gastoHastaHoy)}).`); }
  if (proy) frases.push(`A este ritmo, el mes cierra con gastos de unos ${fmt(proy)}.`);
  if (falta) frases.push(`Faltan ${fmt(falta)} en pagos del mes. Después de pagarlos ${quedaria >= 0 ? `les quedarían ${fmt(quedaria)}` : `faltarían ${fmt(-quedaria)}`}.`);
  if (A.ahorro) frases.push(`Este mes han ahorrado ${fmt(A.ahorro)}. 👏`);
  const topSube = S.categorias.filter(c => c.tipo === 'gasto' && (gCat[c.id] || 0) > (gCatAnt[c.id] || 0) * 1.2 && (gCat[c.id] || 0) - (gCatAnt[c.id] || 0) > 50000).sort((a, b) => (gCat[b.id] - (gCatAnt[b.id] || 0)) - (gCat[a.id] - (gCatAnt[a.id] || 0)))[0];
  if (topSube) frases.push(`Lo que más subió: ${topSube.nombre} (${fmt(gCat[topSube.id])}, el mes pasado ${fmt(gCatAnt[topSube.id] || 0)}).`);

  const cats = S.categorias.filter(c => c.tipo === 'gasto' && gCat[c.id]).sort((a, b) => gCat[b.id] - gCat[a.id]);
  v.innerHTML = `<button class="btn ia-btn" data-resumen>✨ Resumen del mes con consejos<span>Lo escribe el asistente con sus datos</span></button><div class="card semaforo ${estado[0]}"><div class="big">${estado[1]} ${estado[2]}</div>${frases.map(f => `<p>${f}</p>`).join('')}</div>
  <div class="card"><h3>Gasto: este mes vs el pasado</h3>${barras([
    { l: `${MESES[+mAct.slice(5) - 1]} (hasta hoy)`, v: A.gasto, c: 'var(--gas)' },
    { l: `${MESES[+mAnt.slice(5) - 1]} hasta el día ${d}`, v: B.gastoHastaHoy, c: '#c9c2d4' },
    { l: `${MESES[+mAnt.slice(5) - 1]} completo`, v: B.gasto, c: '#c9c2d4' },
  ])}</div>
  <div class="card"><h3>¿En qué se va la plata este mes?</h3>${cats.length ? barras(cats.map(c => ({ l: `${ico(c)} ${esc(c.nombre)}`, v: gCat[c.id], s: gCatAnt[c.id] ? `mes pasado ${fmt(gCatAnt[c.id])}` : '' })), 'var(--gas)') : '<p class="muted">Sin gastos todavía.</p>'}</div>
  <div class="card"><h3>¿Cuánto nos sobró cada mes?</h3><p class="small muted" style="margin-top:-6px">Ingresos menos gastos y ahorro. Rojo = ese mes se gastó más de lo que entró.</p>${columnas(meses.map(m => ({ l: nom3(m), v: libre(m) })))}</div>
  <div class="card"><h3>Ahorro</h3><p style="margin:0 0 6px">En los últimos 6 meses han ahorrado <b class="pos">${fmt(ahorroTot)}</b>.</p>${columnas(meses.map(m => ({ l: nom3(m), v: porMes[m].ahorro, c: 'var(--pri)' })))}<p class="small muted">Para que cuente, registren el ahorro con el tipo "Ahorro".</p></div>
  ${conDatos.length < 3 ? '<p class="small muted" style="text-align:center">La app empezó hace poco: los gráficos se van llenando a medida que registren los movimientos de cada mes.</p>' : ''}`;
  bindIA(v);
}

// ---------- Movimientos ----------
function vMovs(v) {
  const f = S.filtro;
  const lista = S.movs.filter(x => (!f.persona || x.persona_id == f.persona) && (!f.cuenta || x.cuenta_id == f.cuenta || x.cuenta_destino_id == f.cuenta) && (!f.tipo || x.tipo === f.tipo) && (!f.q || (x.descripcion || '').toLowerCase().includes(f.q.toLowerCase())));
  const tot = totales(lista);
  v.innerHTML = quickHTML() + `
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
// Tamaño: del campo "tamaño" o, si no, del nombre ("Arroz 500 g", "Aceite 3 L"). Sirve para comparar precio por kilo, litro o unidad.
const RX_TAM = /(\d+(?:[.,]\d+)?)\s*(kg|kilos?|gr?s?|gramos?|lbs?|libras?|ml|cc|lt?s?|litros?|und|unidades?|u)\b/i;
function baseDe(p) {
  const pu = { kg: 1000, lb: 500, g: 1, l: 1000, ml: 1 }[p.unidad];
  if (pu) return { q: pu, tipo: ['l', 'ml'].includes(p.unidad) ? 'ml' : 'g' };
  const m = String(p.tamano || '').match(RX_TAM) || String(p.nombre || '').match(RX_TAM); if (!m) return null;
  const n = +m[1].replace(',', '.'), u = m[2].toLowerCase(); if (!n) return null;
  if (/^k/.test(u)) return { q: n * 1000, tipo: 'g' };
  if (/^lb|^libra/.test(u)) return { q: n * 500, tipo: 'g' };
  if (/^g/.test(u)) return { q: n, tipo: 'g' };
  if (/^(ml|cc)/.test(u)) return { q: n, tipo: 'ml' };
  if (/^l/.test(u)) return { q: n * 1000, tipo: 'ml' };
  return { q: n, tipo: 'und' };
}
function ppb(p) { const b = baseDe(p); if (!b || !+p.precio) return null; const k = b.tipo === 'und' ? 1 : 1000; return { v: +p.precio / b.q * k, tipo: b.tipo, txt: b.tipo === 'g' ? 'kilo' : b.tipo === 'ml' ? 'litro' : 'unidad' }; }
const ppbTxt = p => { const x = ppb(p); return x && !['kg', 'l', 'und'].includes(p.unidad) ? `<span class="muted small"> (${fmt(x.v)}/${x.txt})</span>` : ''; };
const sinTam = t => normN(t).replace(new RegExp(RX_TAM.source, 'gi'), ' ').replace(/\b(x|por)\b/g, ' ').replace(/\s+/g, ' ').trim();
// Grupos comparables: mismo producto (o mismo "Comparar con"); si todos tienen tamaño, se compara por kilo/litro aunque el empaque cambie.
function gruposComparables() {
  const g = {};
  S.productos.filter(p => +p.precio).forEach(p => { const b = ppb(p); const k = b ? 'B|' + sinTam(p.grupo || p.nombre) + '|' + b.tipo : grupoKey(p); (g[k] ||= []).push(p); });
  return Object.entries(g).filter(([, a]) => a.length > 1).map(([k, a]) => { const porB = k.startsWith('B|'); const val = p => porB ? ppb(p).v : +p.precio; return { porB, txt: porB ? ppb(a[0]).txt : '', val, arr: [...a].sort((x, y) => val(x) - val(y)) }; });
}
function comparativo() {
  const res = {};
  gruposComparables().forEach(G => { const min = G.arr[0]; G.arr.forEach(p => res[p.id] = { min, ahorro: G.val(p) - G.val(min), porB: G.porB, txt: G.txt, n: G.arr.length }); });
  return res;
}
function historial(pid, lidActual) {
  const prev = S.items.filter(x => x.producto_id === pid && x.lista_id !== lidActual).map(x => ({ ...x, f: byId(S.listas, x.lista_id)?.fecha || '' })).sort((a, b) => b.f.localeCompare(a.f));
  return prev[0] ? { ultimo: prev[0], veces: prev.length } : null;
}
// Son vegetarianos: nunca mostrar precios de productos con carne (salvo versiones veganas/de soya/gluten)
const esCarne = n => /(practicarne|menudencia|\bpollo|\bres\b|cerdo|salchich|jam[oó]n|tocineta|chorizo|morcilla|\bcarne|at[uú]n|pescado|tilapia|camar[oó]n|costilla|pechuga|mortadela|salami|longaniza)/i.test(n || '') && !/(vegan|vegetal|vegetarian|soya|gluten|garbanzo|plant)/i.test(n || '');
// ---------- Comparador de precios en internet (D1, Jumbo, Olímpica, Supermú, Mundo Huevo; se revisan solos cada 3 días) ----------
const TIENDAS_WEB = { d1: 'D1', jumbo: 'Jumbo', olimpica: 'Olímpica', supermu: 'Supermú', mundohuevo: 'Mundo Huevo', exito: 'Éxito', carulla: 'Carulla', mayorista: 'Mayorista' }; // Éxito y Carulla: precio según resultados de Google (Serper). Mayorista: boletín oficial semanal (DANE SIPSA), precio al por mayor
const porUnidad = w => +w.cantidad ? +w.precio / +w.cantidad : null;
// Mejor opción en internet. Si se conoce el tamaño, compara por precio por gramo/ml/unidad (evita comparar 500 g con 1 kg).
function mejorWeb(p) {
  const ws = (S.web || []).filter(w => w.producto_id === p.id && +w.precio);
  if (!ws.length) return null;
  const ref = ws.find(w => TIENDAS_WEB[w.tienda] === p.tienda && porUnidad(w));
  const ub = ref?.unidad_base || ws.find(porUnidad)?.unidad_base;
  const comp = ws.filter(w => porUnidad(w) && w.unidad_base === ub);
  const pu = comp.length >= 2 || (ref && comp.length);
  const s = pu ? [...comp].sort((a, b) => porUnidad(a) - porUnidad(b)) : [...ws].sort((a, b) => a.precio - b.precio);
  return { mejor: s[0], todas: s, pu, ref };
}
function consumo() {
  const r = {};
  S.items.forEach(x => { const l = byId(S.listas, x.lista_id); if (!x.comprado && !l?.cerrada) return; const o = r[x.producto_id] ||= { veces: 0, cant: 0 }; o.veces++; o.cant += +x.cantidad || 1; });
  return r;
}
function ahorroRecs() {
  const c = consumo();
  return S.productos.map(p => {
    const m = mejorWeb(p); if (!m) return null;
    const k = c[p.id] || { veces: 0, cant: 0 }, ref = +p.precio, b = m.mejor;
    let ahorro = 0;
    if (TIENDAS_WEB[b.tienda] !== p.tienda && ref) {
      if (m.pu && m.ref) ahorro = Math.round((ref / +m.ref.cantidad - porUnidad(b)) * +m.ref.cantidad);   // por tamaño
      else if (b.precio < ref && b.precio > ref * 0.5) ahorro = ref - b.precio;                          // misma presentación aprox.
    }
    ahorro = Math.max(0, ahorro);
    return { p, m, veces: k.veces, cant: k.cant, ahorro };
  }).filter(Boolean).sort((a, b) => b.veces - a.veces || b.ahorro - a.ahorro);
}
function cambiosWeb(dias = 4) {
  const desde = Date.now() - dias * 864e5, mios = new Set(S.productos.map(p => p.id));
  const cs = (S.web || []).filter(w => w.cambio_en && +w.precio_ant && new Date(w.cambio_en) >= desde && mios.has(w.producto_id));
  return { bajaron: cs.filter(w => +w.precio < +w.precio_ant), subieron: cs.filter(w => +w.precio > +w.precio_ant) };
}
function preciosWebInicioHTML() {
  const c = cambiosWeb(); if (!c.bajaron.length && !c.subieron.length) return '';
  return `<div class="card" data-irbarato style="cursor:pointer"><b>🏷️ Precios en los supermercados</b><p class="small" style="margin:4px 0 0">${c.bajaron.length ? `<span class="pos">${c.bajaron.length} bajaron</span>` : ''}${c.bajaron.length && c.subieron.length ? ' · ' : ''}${c.subieron.length ? `<span class="neg">${c.subieron.length} subieron</span>` : ''}. Toca para ver dónde comprar barato →</p></div>`;
}
function dondeBaratoHTML() {
  if (!(S.web || []).length) return `<div class="card"><h3>🏆 Dónde comprar barato</h3><p class="muted small">Todavía estoy buscando sus productos en D1, Jumbo, Olímpica, Supermú y Mundo Huevo. Vuelve en un rato.</p></div>`;
  const recs = ahorroRecs(), compran = recs.some(r => r.veces);
  const base = (compran ? recs.filter(r => r.veces) : recs).filter(r => r.ahorro > 0);
  const ruta = {}; base.forEach(r => (ruta[r.m.mejor.tienda] ||= []).push(r));
  const tiendas = Object.entries(ruta).map(([t, rs]) => [t, rs, rs.reduce((s, r) => s + r.ahorro * Math.max(1, r.veces ? r.cant / r.veces : 1), 0)]).sort((a, b) => b[2] - a[2]);
  const linea = r => `<div class="row between small" style="margin:4px 0"><span><b>${esc(r.p.nombre)}</b><br><span class="muted">${esc(r.m.mejor.nombre_web || '')}</span>${r.m.mejor.oferta ? ` <span class="chip cheap">Oferta${r.m.mejor.vence ? ' hasta ' + r.m.mejor.vence.slice(8, 10) + '/' + r.m.mejor.vence.slice(5, 7) : ''}</span>` : ''}</span><span style="text-align:right"><b class="pos">${fmt(r.m.mejor.precio)}</b><br><span class="muted">ahorran ${fmt(r.ahorro)}${r.p.tienda ? ' vs ' + esc(r.p.tienda) : ''}</span></span></div>`;
  const top = recs.filter(r => r.veces).slice(0, 10);
  const c = cambiosWeb(7), ult = (S.web || []).reduce((m, w) => w.actualizado > m ? w.actualizado : m, '');
  const cambio = w => { const p = byId(S.productos, w.producto_id); return `<div class="row between small"><span>${esc(p?.nombre || '')} · ${TIENDAS_WEB[w.tienda] || w.tienda}</span><span><s class="muted">${fmt(w.precio_ant)}</s> <b class="${+w.precio < +w.precio_ant ? 'pos' : 'neg'}">${fmt(w.precio)}</b></span></div>`; };
  return `<div class="card"><h3>🏆 Dónde comprar barato</h3><p class="small muted" style="margin-top:-6px">${compran ? 'De lo que ustedes más compran,' : 'De sus productos,'} esto está más barato en estas tiendas. Así pueden armar la ruta del mercado.</p>
    ${tiendas.length ? tiendas.map(([t, rs, ah]) => `<details class="ruta"><summary><b>${TIENDAS_WEB[t] || t}</b> · ${rs.length} producto${rs.length > 1 ? 's' : ''} · ahorran <b class="pos">${fmt(ah)}</b></summary>${rs.map(linea).join('')}</details>`).join('') : '<p class="muted small">Por ahora lo que compran ya está a buen precio donde lo compran. 👍</p>'}</div>
  ${top.length ? `<div class="card"><h3>⭐ Lo que más compran</h3><div class="list">${top.map(r => `<div class="it"><div style="flex:1"><div class="t">${esc(r.p.nombre)}</div><div class="s">${r.veces} ${r.veces > 1 ? 'veces' : 'vez'} · más barato en <b>${TIENDAS_WEB[r.m.mejor.tienda]}</b> a ${fmt(r.m.mejor.precio)}</div></div></div>`).join('')}</div></div>` : ''}
  ${c.bajaron.length + c.subieron.length ? `<div class="card"><h3>📉 Cambios de precio (última semana)</h3>${c.bajaron.map(cambio).join('')}${c.subieron.map(cambio).join('')}</div>` : ''}
  <p class="small muted" style="margin:0 4px 12px">Precios de internet de D1, Jumbo, Olímpica, Supermú y Mundo Huevo, Éxito y Carulla según Google (sus 30 productos más comprados) y precio de referencia de la Mayorista (boletín oficial, cada lunes). Se revisan solos cada 3 días a las 6 a. m.${ult ? ' · última vez ' + new Date(ult).toLocaleDateString('es-CO', { day: 'numeric', month: 'short' }) : ''}. Pueden variar un poco en la tienda física. <a href="#" id="pw-ya">Revisar ahora</a></p>`;
}
async function revisarPreciosYa(btn) {
  btn.textContent = 'Revisando… (puede tardar un minuto)';
  const { data, error } = await sb.functions.invoke('precios-web', { body: { modo: 'todo' } });
  if (error || data?.error) { alert('No se pudo revisar ahora: ' + (data?.error || error.message)); }
  await loadBase(); render();
}
const AYUDA_MERCADO = {
  elegir: 'Antes de salir: busca lo que necesitan y toca <b>+</b> para agregarlo a la lista.',
  lista: 'Lo que van a comprar y cuánto costaría. Puedes cambiar cantidades aquí.',
  tienda: 'En la tienda: marca ✓ cada cosa al echarla al carro. Si dudas de un precio, usa <b>¿Está barato?</b>. Al pagar, sube la foto de la factura.',
  precios: 'Dónde está más barato lo que ustedes compran: D1, Jumbo, Olímpica, Supermú y Mundo Huevo (se revisa solo cada 3 días) y las tiendas que han visitado.',
};
function vMercado(v) {
  const L = lista();
  if (!L) { v.innerHTML = `<div class="card"><p>No hay listas.</p><button class="btn primary" id="nl">Nueva lista</button> <button class="btn" id="fac">📷 Subir factura</button></div>`; $('#nl').onclick = nuevaLista; $('#fac').onclick = () => subirFactura(null); return; }
  const its = itemsDe(L.id), map = Object.fromEntries(its.map(x => [x.producto_id, x]));
  const total = its.reduce((s, x) => s + x.cantidad * x.precio, 0), sinP = its.filter(x => !+x.precio).length;
  const carro = its.filter(x => x.comprado).reduce((s, x) => s + x.cantidad * x.precio, 0);
  const pres = +L.presupuesto || 0, p = pres ? total / pres : 0;
  const comp = comparativo();
  const t = totales(S.movs);
  v.innerHTML = `
  <div class="card sticky-total">
    <div class="row between"><select id="ml" style="flex:1">${S.listas.map(l => `<option value="${l.id}" ${l.id === L.id ? 'selected' : ''}>${esc(l.nombre || 'Lista')} · ${l.fecha}${l.cerrada ? ' ✓' : ''}</option>`).join('')}</select><button class="btn sm" id="nl">Nueva</button></div>
    <div class="row between" style="margin-top:8px"><span>Costaría <b>${fmt(total)}</b>${sinP ? ` <span class="small muted">+ ${sinP} sin precio</span>` : ''} · ya en el carro ${fmt(carro)}</span><button class="btn sm" id="pres">${pres ? 'Límite ' + fmt(pres) : 'Poner límite'}</button></div>
    ${pres ? `<div class="bar ${p > 1 ? 'over' : ''}"><div style="width:${Math.min(100, p * 100)}%;${p >= .9 && p <= 1 ? 'background:#e9b44c' : ''}"></div></div>` : ''}
    <p class="small muted" style="margin:6px 0 0">Saldo del mes en finanzas: <b class="${t.saldo < 0 ? 'neg' : ''}">${fmt(t.saldo)}</b>${L.cerrada ? ' · <span class="chip cheap">Compra cerrada y registrada</span>' : ''}</p>
  </div>
  <div class="tabs2">${[['elegir', '📝 1. ¿Qué necesitamos?'], ['lista', `📋 2. Mi lista (${its.length})`], ['tienda', '🛒 3. Estoy comprando'], ['precios', '💲 ¿Dónde es más barato?']].map(([k, n]) => `<button class="btn ${S.mTab === k ? 'on' : ''}" data-mt="${k}">${n}</button>`).join('')}</div>
  <p class="ayuda">${AYUDA_MERCADO[S.mTab] || ''}</p>
  ${L.cerrada ? `<div class="card"><p style="margin:0 0 8px"><b>✓ Esta compra ya quedó registrada${L.tienda ? ' (' + esc(L.tienda) + ')' : ''}.</b></p><button class="btn primary grande" id="nl2" style="width:100%">Empezar una lista nueva</button></div>` : ''}
  <div id="mv"></div>
  ${['lista', 'tienda'].includes(S.mTab) ? `<button class="btn grande" id="fac" style="width:100%;margin-top:10px">📷 Ya pagué: subir foto de la factura</button>
  <p class="small muted" style="text-align:center;margin:4px 0 0">La app lee productos, cantidades y precios, actualiza los precios de esa tienda y registra el gasto en finanzas.</p>` : ''}`;
  if ($('#nl2')) $('#nl2').onclick = nuevaLista;
  if ($('#fac')) $('#fac').onclick = () => subirFactura(L);
  $('#ml').onchange = e => { S.listaId = e.target.value; localStorage.setItem('h-lista', S.listaId); vMercado(v); };
  $('#nl').onclick = nuevaLista;
  $('#pres').onclick = async () => { const r = await pedir('Tope de esta lista', [{ label: 'Valor máximo (0 para quitar)', valor: pres || '', num: true }]); if (!r) return; L.presupuesto = Number(r[0].replace(/[^\d]/g, '')) || 0; await q(sb.from('listas').update({ presupuesto: L.presupuesto }).eq('id', L.id)); vMercado(v); };
  v.querySelectorAll('[data-mt]').forEach(b => b.onclick = () => { S.mTab = b.dataset.mt; vMercado(v); });
  const mv = $('#mv');
  $('#fab').classList.toggle('hidden', S.mTab === 'tienda' || S.mTab === 'precios');

  if (S.mTab === 'elegir') {
    const prods = S.productos.filter(p => (!S.fCat || p.categoria === S.fCat) && (!S.fTienda || p.tienda === S.fTienda) && (!S.fBus || p.nombre.toLowerCase().includes(S.fBus.toLowerCase())));
    mv.innerHTML = `<div class="card"><div class="grid">
      <input id="fb" placeholder="Buscar producto" value="${esc(S.fBus)}">
      <select id="fc"><option value="">Todas las categorías</option>${CAT_MERCADO.map(c => `<option ${S.fCat === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
      <select id="ft"><option value="">Todas las tiendas</option>${S.tiendas.map(t => `<option ${S.fTienda === t.nombre ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select>
    </div></div>
    <div class="card list">${prods.map(pr => {
      const e = map[pr.id], c = comp[pr.id];
      const tag = c ? (c.min.id === pr.id ? '<span class="chip cheap">Más barato</span>' : `<span class="chip up">${fmt(c.ahorro)}${c.porB ? ' por ' + c.txt : ''} más caro que ${esc(c.min.tienda)}</span>`) : '';
      return `<div class="it"><div style="flex:1" data-ep="${pr.id}"><div class="t">${esc(pr.nombre)}</div><div class="s">${precioTxt(pr.precio)}${pr.unidad ? ' / ' + esc(pr.unidad) : ''}${ppbTxt(pr)} · ${esc(pr.tienda || '')} ${tag}</div></div>
      <div class="qty"><button data-q="${pr.id}" data-d="-1">−</button><span>${e ? +e.cantidad : 0}</span><button data-q="${pr.id}" data-d="1">+</button></div></div>`;
    }).join('') || '<p class="muted">Sin productos. Toca + para crear uno.</p>'}</div>`;
    $('#fb').oninput = e => { S.fBus = e.target.value; clearTimeout(S._fb); S._fb = setTimeout(() => { vMercado(v); const i = $('#fb'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }, 350); };
    $('#fc').onchange = e => { S.fCat = e.target.value; vMercado(v); };
    $('#ft').onchange = e => { S.fTienda = e.target.value; vMercado(v); };
    mv.querySelectorAll('[data-ep]').forEach(el => el.onclick = () => formProducto(byId(S.productos, el.dataset.ep)));
  }

  if (S.mTab === 'lista' || S.mTab === 'tienda') {
    const grupos = {};
    its.forEach(x => { const pr = byId(S.productos, x.producto_id); if (pr) (grupos[pr.categoria || 'Otros'] ||= []).push([x, pr]); });
    const orden = [...CAT_MERCADO, ...Object.keys(grupos).filter(k => !CAT_MERCADO.includes(k))].filter(k => grupos[k]);
    let ahorroPosible = 0;
    if (S.mTab === 'tienda') {
      const pend = its.filter(x => !x.comprado).length;
      mv.innerHTML = `<div class="card"><label style="margin-top:0">¿Dónde están mercando?</label><input id="lt" list="dl-lt" placeholder="Ej: D1, Éxito, plaza" value="${esc(L.tienda || '')}"><datalist id="dl-lt">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
        <p class="small muted" style="margin:8px 0 0">${its.length ? `Marca cada producto al echarlo al carro. Faltan <b>${pend}</b>.` : 'Tu lista está vacía. Puedes armarla en "1. ¿Qué necesitamos?" o, al pagar, subir la foto de la factura.'}</p></div>` + `<div class="card barato"><h3>💲 ¿Está barato?</h3><p class="small muted" style="margin-top:-6px">Antes de echarlo al carro, compara con lo que cuesta en otras tiendas.</p><div class="row"><button class="btn primary" id="eb-foto" style="flex:1">📷 Foto del precio</button><button class="btn" id="eb-txt" style="flex:1">✍️ Escribirlo</button></div><button class="btn" id="eb-gal" style="width:100%;margin-top:8px">🖼️ Subir fotos de la galería</button><p class="small muted" style="margin:6px 0 0">¿Tomaste fotos de precios en la calle? Elige varias y quedan guardadas para comparar.</p></div>` + orden.map(cat => `<div class="card tienda"><h3>${esc(cat)}</h3>${grupos[cat].map(([x, pr]) => `<label class="it-t ${x.comprado ? 'done' : ''}"><input type="checkbox" data-b="${pr.id}" ${x.comprado ? 'checked' : ''}><span class="t">${esc(pr.nombre)}</span><span class="q">×${+x.cantidad}</span></label>`).join('')}</div>`).join('') + (L.cerrada ? '' : '<div class="card"><button class="btn acc grande" id="cc" style="width:100%">Terminé: registrar la compra</button></div>');
      $('#eb-foto').onclick = () => fotoEtiqueta(L);
      $('#eb-txt').onclick = () => estaBarato(L, {});
      $('#eb-gal').onclick = fotosGaleria;
      $('#lt').onchange = async e => { L.tienda = e.target.value.trim(); await q(sb.from('listas').update({ tienda: L.tienda }).eq('id', L.id)); };
      mv.querySelectorAll('[data-b]').forEach(c => c.onchange = async () => { const x = map[c.dataset.b]; if (c.checked && !+x.precio && !(await pedirPrecio(L, x))) { c.checked = false; return; } x.comprado = c.checked; await q(sb.from('lista_items').update({ comprado: x.comprado }).eq('lista_id', L.id).eq('producto_id', x.producto_id)); vMercado(v); });
      if ($('#cc')) $('#cc').onclick = () => cerrarCompra(L, carro || total);
      return;
    }
    mv.innerHTML = orden.map(cat => `<div class="card"><div class="row between"><h3>${esc(cat)}</h3><span class="muted small">${fmt(grupos[cat].reduce((s, [x]) => s + x.cantidad * x.precio, 0))}</span></div><div class="list">${grupos[cat].map(([x, pr]) => {
      const c = comp[pr.id], h = historial(pr.id, L.id);
      let extra = '';
      if (c && c.min.id !== pr.id) { ahorroPosible += c.ahorro * x.cantidad; extra += ` <button class="btn sm" data-sw="${pr.id}" data-to="${c.min.id}">Cambiar a ${esc(c.min.tienda)} (−${fmt(c.ahorro)})</button>`; }
      if (h) { const dif = +pr.precio - +h.ultimo.precio; extra += ` <span class="chip ${dif > 0 ? 'up' : dif < 0 ? 'cheap' : ''}">Última vez ${h.ultimo.f}: ${fmt(h.ultimo.precio)}</span>`; }
      return `<div class="it ${x.comprado ? 'done' : ''}"><input type="checkbox" style="width:22px;height:22px" data-b="${pr.id}" ${x.comprado ? 'checked' : ''}>
      <div style="flex:1"><div class="t">${esc(pr.nombre)}</div><div class="s">${+x.precio ? `${fmt(x.precio)} × ${+x.cantidad} = ${fmt(x.precio * x.cantidad)}` : precioTxt(0) + ' × ' + +x.cantidad} · ${esc(pr.tienda || '')}${extra}</div></div>
      <div class="qty"><button data-q="${pr.id}" data-d="-1">−</button><span>${+x.cantidad}</span><button data-q="${pr.id}" data-d="1">+</button></div></div>`;
    }).join('')}</div></div>`).join('') || '<div class="card muted">La lista está vacía. Ve a "1. ¿Qué necesitamos?" y toca + en lo que falta.</div>';
    mv.innerHTML += `<div class="card">
      ${ahorroPosible > 0 ? `<p>Si cambias a la opción más barata ahorras <b class="pos">${fmt(ahorroPosible)}</b>.</p>` : ''}
      <div class="row wrap"><button class="btn" id="qc">Quitar lo comprado</button><button class="btn danger" id="vc">Vaciar lista</button>
      ${L.cerrada ? '' : '<button class="btn acc" id="cc">Cerrar compra y registrar gasto</button>'}</div></div>`;
    mv.querySelectorAll('[data-b]').forEach(c => c.onchange = async () => { const x = map[c.dataset.b]; if (c.checked && !+x.precio && !(await pedirPrecio(L, x))) { c.checked = false; return; } x.comprado = c.checked; await q(sb.from('lista_items').update({ comprado: x.comprado }).eq('lista_id', L.id).eq('producto_id', x.producto_id)); vMercado(v); });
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
    const multi = gruposComparables();
    const tiendaGasto = {};
    S.items.forEach(x => { const pr = byId(S.productos, x.producto_id), l = byId(S.listas, x.lista_id); if (pr && l?.cerrada) tiendaGasto[pr.tienda] = (tiendaGasto[pr.tienda] || 0) + x.cantidad * x.precio; });
    mv.innerHTML = dondeBaratoHTML() + `<div class="card"><h3>Productos con varias opciones</h3>${multi.length ? multi.map(G => { const s = G.arr; return `<div style="margin:8px 0"><b>${esc(G.porB ? s[0].grupo || s[0].nombre.replace(new RegExp(RX_TAM.source, 'gi'), '').trim() : s[0].grupo || s[0].nombre)}</b>${G.porB ? ` <span class="small muted">· comparado por ${G.txt}</span>` : ''}${s.map((p, i) => `<div class="row between small"><span>${esc(p.nombre)} · ${esc(p.tienda)}</span><span class="${i ? 'neg' : 'pos'}">${fmt(p.precio)}${G.porB ? ` <span class="muted">(${fmt(G.val(p))}/${G.txt})</span>` : ''}</span></div>`).join('')}</div>`; }).join('') : '<p class="muted">Para comparar, pon el mismo texto en "Comparar con" en productos equivalentes de distintas tiendas.</p>'}</div>
    <div class="card"><h3>Gasto histórico por tienda (listas cerradas)</h3><div class="list">${Object.entries(tiendaGasto).sort((a, b) => b[1] - a[1]).map(([t, val]) => `<div class="it"><span>${esc(t)}</span><b>${fmt(val)}</b></div>`).join('') || '<p class="muted">Sin compras cerradas.</p>'}</div></div>`;
    if ($('#pw-ya')) $('#pw-ya').onclick = e => { e.preventDefault(); revisarPreciosYa(e.target); };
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
  const tiene = lista() && itemsDe(S.listaId).length;
  const r = await pedir('Nueva lista de mercado', [{ label: 'Nombre', valor: 'Mercado' }, ...(tiene ? [{ label: '¿Arrancar con los productos de la lista actual?', opciones: [['si', 'Sí, copiarlos'], ['no', 'No, lista vacía']], valor: 'si' }] : [])]);
  if (!r) return; const nombre = r[0] || 'Mercado'; const copiar = tiene && r[1] === 'si';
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
    <label>¿Dónde compraron?</label><input id="cc-d" list="dl-cc" placeholder="Ej: D1, Éxito, plaza" value="${esc(L.tienda || '')}"><datalist id="dl-cc">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
    <div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="cc-x">Cancelar</button><button type="button" class="btn acc" id="cc-ok">Registrar</button></div>`;
  $('#cc-x').onclick = () => $('#dlg').close();
  $('#cc-ok').onclick = async () => {
    const valor = Number($('#cc-v').value.replace(/[^\d]/g, '')), cuenta = +$('#cc-c').value;
    const donde = $('#cc-d').value.trim();
    if (!valor) return falta('#cc-v', 'Falta el total pagado');
    if (!cuenta) return falta('#cc-c', 'Elige con qué cuenta pagaron');
    if (!donde) return falta('#cc-d', 'Escribe dónde compraron');
    const [mov] = await q(sb.from('movimientos').insert({ tipo: 'gasto', valor, fecha: $('#cc-f').value, cuenta_id: cuenta, persona_id: byId(S.cuentas, cuenta)?.persona_id, categoria_id: cat?.id, descripcion: 'Mercado: ' + donde, lista_id: L.id }).select());
    await q(sb.from('listas').update({ cerrada: true, movimiento_id: mov.id, tienda: donde }).eq('id', L.id));
    await asegurarTienda(donde);
    for (const x of itemsDe(L.id)) { const pr = byId(S.productos, x.producto_id); if (pr && +pr.precio !== +x.precio && x.comprado) await sb.from('productos').update({ precio: x.precio }).eq('id', pr.id); }
    $('#dlg').close(); toast('Compra registrada en finanzas'); await loadBase(); await loadMes(); render();
  };
  $('#dlg').showModal();
}
const slugT = n => n.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-');
async function asegurarTienda(n) {
  if (!n || S.tiendas.some(t => t.nombre.toLowerCase() === n.toLowerCase())) return;
  const t = { id: slugT(n), nombre: n }; S.tiendas.push(t); await sb.from('tiendas').upsert(t);
}
function achicar(f, max = 2000) {
  return new Promise((ok, ko) => {
    const img = new Image();
    img.onload = () => { const k = Math.min(1, max / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(img.src); ok(c.toDataURL('image/jpeg', .85).split(',')[1]); };
    img.onerror = () => ko(new Error('la imagen no se pudo abrir')); img.src = URL.createObjectURL(f);
  });
}
function subirFactura(L) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    toast('Leyendo la factura… puede tardar unos 20 segundos');
    try {
      const imagen = await achicar(f);
      const { data, error } = await sb.functions.invoke('leer-factura', { body: { imagen, tipo: 'image/jpeg', tiendas: S.tiendas.map(t => t.nombre), productos: [...new Set(S.productos.map(p => p.nombre))] } });
      let msg = data?.error; if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = error.message; } }
      if (msg) return toast('No pude leer la factura: ' + msg);
      if (!data.items?.length) return toast('No encontré productos en la foto. Intenta con una foto más cerca y con buena luz.');
      revisarFactura(L, data);
    } catch (e) { toast('No pude leer la factura: ' + e.message); }
  };
  inp.click();
}
function revisarFactura(L, d) {
  const F = $('#dlg-form'), cat = S.categorias.find(c => c.nombre === 'Mercado' && c.tipo === 'gasto');
  let its = d.items.map(x => ({ ...x }));
  const fila = (x, i) => `<div class="fac-it" data-i="${i}"><input class="fn" value="${esc(x.nombre)}"><div class="row"><input class="fq" inputmode="decimal" value="${+x.cantidad}" title="Cantidad"><span class="small muted">×</span><input class="fp" inputmode="numeric" value="${Math.round(x.precio_unitario)}" title="Precio unitario"><button type="button" class="btn sm" data-del="${i}">✕</button></div></div>`;
  const pintar = () => {
    F.innerHTML = `<h3 style="margin-top:0">Revisa la factura</h3>
      <label${d.tienda ? '' : ' style="color:#c0392b"'}>${d.tienda ? '¿Dónde compraron?' : 'No se ve la tienda en la foto: ¿dónde compraron?'}</label>
      <input id="rf-t" list="dl-rf" placeholder="Ej: D1, Éxito, plaza" value="${esc(d.tienda || L?.tienda || '')}"><datalist id="dl-rf">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
      <div class="row"><div style="flex:1"><label>Fecha</label><input id="rf-f" type="date" value="${d.fecha || today()}"></div><div style="flex:1"><label>Pagado con</label><select id="rf-c">${opts(S.cuentas, null, 'Elegir cuenta')}</select></div></div>
      <label>Productos (${its.length}) · corrige lo que esté mal</label><div class="small muted">Nombre · cantidad × precio unitario</div>
      <div id="rf-its">${its.map(fila).join('')}</div>
      <label>Total pagado</label><input id="rf-v" inputmode="numeric" value="${Math.round(d.total || its.reduce((s, x) => s + x.cantidad * x.precio_unitario, 0))}">
      <div class="row" style="justify-content:flex-end;margin-top:14px"><button type="button" class="btn" id="rf-x">Cancelar</button><button type="button" class="btn acc" id="rf-ok">Guardar compra</button></div>`;
    $('#rf-x').onclick = () => $('#dlg').close();
    F.querySelectorAll('[data-del]').forEach(b => b.onclick = () => { leer(); its.splice(+b.dataset.del, 1); const t = $('#rf-t').value, c = $('#rf-c').value, fe = $('#rf-f').value; pintar(); $('#rf-t').value = t; $('#rf-c').value = c; $('#rf-f').value = fe; });
    $('#rf-ok').onclick = guardar;
  };
  const leer = () => F.querySelectorAll('.fac-it').forEach(r => { const x = its[+r.dataset.i]; x.nombre = r.querySelector('.fn').value.trim(); x.cantidad = Number(r.querySelector('.fq').value.replace(',', '.')) || 1; x.precio_unitario = Number(r.querySelector('.fp').value.replace(/[^\d]/g, '')) || 0; });
  const guardar = async () => {
    leer();
    const tienda = $('#rf-t').value.trim(), cuenta = +$('#rf-c').value, valor = Number($('#rf-v').value.replace(/[^\d]/g, '')), fecha = $('#rf-f').value;
    if (!tienda) return falta('#rf-t', 'Escribe dónde compraron');
    if (!cuenta) return falta('#rf-c', 'Elige con qué cuenta pagaron');
    if (!valor) return falta('#rf-v', 'Falta el total pagado');
    $('#rf-ok').disabled = true;
    try {
      await asegurarTienda(tienda);
      let lista = L && !L.cerrada ? L : null;
      if (!lista) { lista = { id: 'l-' + Date.now().toString(36), nombre: 'Mercado ' + tienda, fecha, presupuesto: 0, tienda }; await q(sb.from('listas').insert(lista)); }
      const tl = tienda.toLowerCase(), now = new Date().toISOString();
      for (const [i, x] of its.filter(x => x.nombre).entries()) {
        const n = x.nombre.toLowerCase();
        let pr = S.productos.find(p => p.nombre.toLowerCase() === n && (p.tienda || '').toLowerCase() === tl) || S.productos.find(p => p.nombre.toLowerCase() === n && (!p.tienda || !+p.precio));
        if (pr) { const upd = { precio: x.precio_unitario, actualizado: now, ...(pr.tienda ? {} : { tienda }) }; Object.assign(pr, upd); await q(sb.from('productos').update(upd).eq('id', pr.id)); }
        else {
          const otro = S.productos.find(p => p.nombre.toLowerCase() === n);
          pr = { id: 'p' + Date.now().toString(36) + i, nombre: x.nombre, precio: x.precio_unitario, unidad: x.unidad || '', categoria: otro?.categoria || x.categoria || 'Despensa', tienda, grupo: otro ? (otro.grupo || otro.nombre) : '', actualizado: now };
          await q(sb.from('productos').insert(pr)); S.productos.push(pr);
        }
        await q(sb.from('lista_items').upsert({ lista_id: lista.id, producto_id: pr.id, cantidad: x.cantidad, comprado: true, precio: x.precio_unitario }));
      }
      const [mov] = await q(sb.from('movimientos').insert({ tipo: 'gasto', valor, fecha, cuenta_id: cuenta, persona_id: byId(S.cuentas, cuenta)?.persona_id, categoria_id: cat?.id, descripcion: 'Mercado: ' + tienda, lista_id: lista.id }).select());
      await q(sb.from('listas').update({ cerrada: true, movimiento_id: mov.id, tienda }).eq('id', lista.id));
      S.listaId = lista.id; localStorage.setItem('h-lista', lista.id);
      $('#dlg').close(); toast('Compra guardada: precios actualizados y gasto registrado'); await loadBase(); await loadMes(); render();
    } catch (e) { $('#rf-ok').disabled = false; toast('No se pudo guardar: ' + e.message); }
  };
  pintar(); $('#dlg').showModal();
}
const UNIDADES = [['', 'Empaque'], ['und', 'Unidad'], ['lb', 'Libra'], ['kg', 'Kilo'], ['g', 'Gramos'], ['l', 'Litro'], ['ml', 'Mililitros'], ['docena', 'Docena'], ['paquete', 'Paquete'], ['bolsa', 'Bolsa'], ['caja', 'Caja'], ['six-pack', 'Six-pack / combo'], ['atado', 'Atado (verduras)']];
function formProducto(p = {}) {
  const edit = !!p.id, F = $('#dlg-form');
  F.innerHTML = `<h3 style="margin-top:0">${edit ? 'Editar' : 'Nuevo'} producto</h3>
    <label>Nombre</label><input id="pp-n" value="${esc(p.nombre || '')}">
    <div class="row"><div style="flex:1"><label>Precio <span class="muted small">(si no lo sabes, déjalo vacío)</span></label><input id="pp-p" inputmode="numeric" placeholder="Sin precio aún" value="${p.precio ? Math.round(p.precio) : ''}"></div>
    <div style="flex:1"><label>Unidad</label><select id="pp-u">${[...UNIDADES, ...(p.unidad && !UNIDADES.some(u => u[0] === p.unidad) ? [[p.unidad, p.unidad]] : [])].map(([u, n]) => `<option value="${u}" ${(p.unidad || '') === u ? 'selected' : ''}>${n}</option>`).join('')}</select></div></div>
    <label>Tamaño <span class="muted small">(opcional: 500 g, 1 L, 30 und)</span></label><input id="pp-z" value="${esc(p.tamano || '')}" placeholder="Para comparar precio por kilo o litro">
    <label>Categoría</label><select id="pp-c">${CAT_MERCADO.map(c => `<option ${p.categoria === c ? 'selected' : ''}>${c}</option>`).join('')}</select>
    <label>Tienda</label><input id="pp-t" list="dl-t" value="${esc(p.tienda || '')}"><datalist id="dl-t">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
    <label>Comparar con (mismo texto en productos equivalentes)</label><input id="pp-g" value="${esc(p.grupo || '')}" placeholder="Ej: arroz 1 kg">
    <div class="row between" style="margin-top:14px">${edit ? '<button type="button" class="btn danger" id="pp-del">Borrar</button>' : '<span></span>'}
    <div class="row"><button type="button" class="btn" id="pp-x">Cancelar</button><button type="button" class="btn primary" id="pp-ok">Guardar</button></div></div>`;
  $('#pp-x').onclick = () => $('#dlg').close();
  if (edit) $('#pp-del').onclick = async () => { if (!confirm('¿Borrar este producto?')) return; await q(sb.from('productos').delete().eq('id', p.id)); $('#dlg').close(); await loadBase(); render(); };
  $('#pp-ok').onclick = async () => {
    const tienda = $('#pp-t').value.trim();
    const row = { nombre: $('#pp-n').value.trim(), precio: Number($('#pp-p').value.replace(/[^\d]/g, '')) || 0, unidad: $('#pp-u').value, tamano: $('#pp-z').value.trim() || null, categoria: $('#pp-c').value, tienda, grupo: $('#pp-g').value.trim(), actualizado: new Date().toISOString() };
    if (!row.nombre) return toast('Falta el nombre');
    if (tienda && !S.tiendas.some(t => t.nombre.toLowerCase() === tienda.toLowerCase())) await q(sb.from('tiendas').upsert({ id: tienda.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-'), nombre: tienda }));
    if (edit) await q(sb.from('productos').update(row).eq('id', p.id)); else await q(sb.from('productos').insert({ id: 'p' + Date.now().toString(36), ...row }));
    $('#dlg').close(); toast('Guardado'); await loadBase(); render();
  };
  $('#dlg').showModal();
}

// ---------- Deudas ----------
// Saldo estimado: parte del saldo del último extracto (campo saldo, fecha "actualizado") y aplica los pagos posteriores.
// Con cada pago, primero se cubre el interés de ese mes (tasa EA → mensual) y el resto baja el capital. Sin tasa, todo va a capital.
function deudaEst(d) {
  const im = d.tasa_ea ? Math.pow(1 + d.tasa_ea / 100, 1 / 12) - 1 : 0, meses = new Set();
  let saldo = +d.saldo || 0, capital = 0, interes = 0, n = 0;
  (S.abonos || []).filter(a => a.deuda_id === d.id && (!d.actualizado || a.fecha > d.actualizado)).forEach(a => {
    const m = a.fecha.slice(0, 7), int = meses.has(m) ? 0 : Math.min(+a.valor, saldo * im); meses.add(m);
    const cap = Math.min(saldo, +a.valor - int); saldo -= cap; capital += cap; interes += int; n++;
  });
  return { saldo, capital, interes, n };
}
const saldoDeuda = d => deudaEst(d).saldo;
function vDeudas(v) {
  const act = S.deudas.filter(d => d.activa);
  const hogar = act.filter(d => d.ambito !== 'empresa').sort((a, b) => (+b.tasa_ea || 0) - (+a.tasa_ea || 0));
  const emp = act.filter(d => d.ambito === 'empresa');
  const sum = (a, k) => a.reduce((s, d) => s + (k === 'saldo' ? saldoDeuda(d) : +d[k] || 0), 0);
  const fCorta = f => f ? `${+f.slice(8)} ${MESES[+f.slice(5, 7) - 1].slice(0, 3)}` : '';
  const tabla = arr => `<table><tr><th>Deuda</th><th class="r">Saldo</th><th class="r">Cuota</th><th class="r">Tasa</th></tr>${arr.map(d => { const e = deudaEst(d); return `<tr data-d="${d.id}"><td>${esc(d.nombre)}<div class="small muted">${esc(nom(S.personas, d.persona_id))}${d.dia_pago ? ' · día ' + d.dia_pago : ''}</div>${e.n ? `<div class="small pos">Abonado a capital ${fmt(e.capital)}${e.interes ? ` · intereses ${fmt(e.interes)}` : ''}</div>` : ''}</td><td class="r">${fmt(e.saldo)}${d.actualizado ? `<div class="small muted">${e.n ? 'aprox.' : 'extracto ' + fCorta(d.actualizado)}</div>` : ''}</td><td class="r">${fmt(d.cuota)}</td><td class="r">${d.tasa_ea ? (+d.tasa_ea).toFixed(1) + '%' : '—'}</td></tr>`; }).join('')}</table>`;
  v.innerHTML = `<div class="grid" style="margin-bottom:12px"><div class="kpi"><div class="l">Deuda del hogar</div><div class="v neg">${fmt(sum(hogar, 'saldo'))}</div></div><div class="kpi"><div class="l">Cuotas al mes</div><div class="v">${fmt(sum(hogar, 'cuota'))}</div></div></div>
  <div class="card"><h3>Hogar (de la más cara a la más barata)</h3>${tabla(hogar)}<p class="small muted">Cada pago ligado a una deuda baja el saldo solo: primero cubre el interés del mes y el resto va a capital (es aproximado). Una vez al mes toquen cada deuda y pongan el saldo del extracto. Todo abono extra va primero a la de mayor tasa.</p></div>
  <div class="card"><h3>Empresa</h3>${tabla(emp)}</div>
  <button class="btn" id="nd">Agregar deuda</button>`;
  v.querySelectorAll('[data-d]').forEach(r => r.onclick = () => formDeuda(byId(S.deudas, r.dataset.d)));
  $('#nd').onclick = () => formDeuda();
}
function formDeuda(d = {}) {
  const F = $('#dlg-form'), edit = !!d.id;
  F.innerHTML = `<h3 style="margin-top:0">${edit ? 'Actualizar' : 'Nueva'} deuda</h3>
  <label>Nombre</label><input id="dd-n" value="${esc(d.nombre || '')}">
  ${edit && deudaEst(d).n ? `<p class="small muted" style="margin:0">Desde el extracto del ${d.actualizado} van ${deudaEst(d).n} pago(s): saldo aproximado hoy ${fmt(saldoDeuda(d))}. Si tienen el extracto nuevo, escriban su saldo y guarden.</p>` : ''}
  <div class="row"><div style="flex:1"><label>${edit ? 'Saldo del extracto' : 'Saldo'}</label><input id="dd-s" inputmode="numeric" value="${edit ? Math.round(saldoDeuda(d)) : ''}"></div><div style="flex:1"><label>Cuota</label><input id="dd-c" inputmode="numeric" value="${d.cuota ? Math.round(d.cuota) : ''}"></div></div>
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
  v.innerHTML = `<div class="atajos"><button class="btn" data-ir="movs">📋 Gastos e ingresos</button><button class="btn" data-ir="como">📊 ¿Cómo vamos?</button></div>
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
    const r = await pedir('Nueva cuenta', [{ label: 'Nombre (ej: Daviplata Ángela)' }, { label: 'Tipo', opciones: [['ahorros', 'Cuenta de banco'], ['billetera', 'Nequi / Daviplata'], ['efectivo', 'Efectivo'], ['tarjeta', 'Tarjeta de crédito']], valor: 'ahorros' }, { label: '¿De quién es?', opciones: S.personas.map(p => [p.id, p.nombre]), valor: S.yo?.id }]);
    if (!r || !r[0].trim()) return;
    await q(sb.from('cuentas').insert({ nombre: r[0].trim(), tipo: r[1], persona_id: +r[2] })); await loadBase(); render();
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
  addEventListener('touchend', () => { if (y0 == null) return; y0 = null; if (dist > 120) { ind.style.height = '44px'; ind.textContent = 'Actualizando…'; location.reload(); } else ind.style.height = '0px'; });
  let oculto = 0;
  document.addEventListener('visibilitychange', () => { if (document.hidden) oculto = Date.now(); else if (oculto && Date.now() - oculto > 60000) refrescar(); });
})();

// ---------- Asistente "Pregúntale" ----------
// La app arma un resumen de sus datos y la función preguntale (Claude) responde. La clave de Claude vive solo en Supabase.
S.chat = JSON.parse(localStorage.getItem('h-chat') || '[]');
const IA_SUG = ['¿En qué gastamos más este mes?', '¿Nos alcanza para lo que falta del mes?', '¿Qué deuda pagamos primero?', '¿Dónde podemos recortar?', '¿Cuánto llevamos en mercado?', '¿Cuánto es el diezmo este mes?'];
function bindIA(v) {
  v.querySelectorAll('[data-ia]').forEach(b => b.onclick = () => abrirIA());
  v.querySelectorAll('[data-irbarato]').forEach(b => b.onclick = () => { S.tab = 'mercado'; S.mTab = 'precios'; localStorage.setItem('h-tab', S.tab); render(); scrollTo(0, 0); });
  v.querySelectorAll('[data-resumen]').forEach(b => b.onclick = () => abrirIA('resumen'));
}
async function abrirIA(modo) {
  S.iaDesde = S.tab === 'ia' ? S.iaDesde : S.tab; S.tab = 'ia'; render(); scrollTo(0, 0);
  if (modo === 'resumen') preguntarIA(null, true);
}
function guardarChat() { S.chat = S.chat.slice(-20); localStorage.setItem('h-chat', JSON.stringify(S.chat)); }
// Texto de la IA → HTML: solo **negrita** y viñetas "- ".
function mdLite(t) {
  return esc(t).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').split('\n').map(l => /^\s*[-•]\s+/.test(l) ? `<li>${l.replace(/^\s*[-•]\s+/, '')}</li>` : l.trim() ? `<p>${l}</p>` : '').join('').replace(/(<li>.*?<\/li>)+/g, m => `<ul>${m}</ul>`);
}
function vIA(v) {
  v.innerHTML = `<div class="row between" style="margin:4px 2px 10px"><button class="btn sm" id="ia-x">‹ Volver</button><b>💬 Pregúntale</b>${S.chat.length ? '<button class="btn sm" id="ia-clr">Borrar</button>' : '<span style="width:60px"></span>'}</div>
  <div id="ia-chat">${S.chat.length ? '' : `<div class="burbuja ia"><p>Hola${S.yo ? ', ' + esc(S.yo.nombre) : ''} 👋 Pregúntame lo que quieras sobre la plata de la casa. Respondo con lo que tienen registrado en la app.</p></div>`}${S.chat.map(m => `<div class="burbuja ${m.rol}">${m.rol === 'ia' ? mdLite(m.texto) : esc(m.texto)}</div>`).join('')}</div>
  <div class="sug">${IA_SUG.map(t => `<button class="chip-btn">${t}</button>`).join('')}<button class="chip-btn" data-resumen>✨ Resumen del mes</button></div>
  <div class="ia-in"><textarea id="ia-q" rows="2" placeholder="Escribe tu pregunta…"></textarea><button class="btn primary" id="ia-send">Enviar</button></div>`;
  $('#ia-x').onclick = () => { S.tab = S.iaDesde && S.iaDesde !== 'ia' ? S.iaDesde : 'inicio'; render(); };
  if ($('#ia-clr')) $('#ia-clr').onclick = () => { S.chat = []; guardarChat(); vIA(v); };
  v.querySelectorAll('.chip-btn:not([data-resumen])').forEach(b => b.onclick = () => preguntarIA(b.textContent));
  bindIA(v);
  $('#ia-send').onclick = () => { const t = $('#ia-q').value.trim(); if (t) preguntarIA(t); };
  $('#ia-q').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#ia-send').click(); } };
  const last = $('#ia-chat').lastElementChild; if (S.chat.length && last) last.scrollIntoView({ block: 'start' });
}
async function preguntarIA(pregunta, resumen) {
  if (S.iaOcupado) return; S.iaOcupado = true;
  const v = $('#view'), historial = S.chat.slice(-10);
  S.chat.push({ rol: 'yo', texto: resumen ? '✨ Resumen del mes con consejos' : pregunta });
  vIA(v);
  const chat = $('#ia-chat'); chat.insertAdjacentHTML('beforeend', '<div class="burbuja ia pensando" id="ia-wait">Pensando… ⏳</div>'); $('#ia-wait').scrollIntoView({ block: 'end' });
  let texto, err;
  try {
    // El asistente siempre mira el mes actual.
    if (S.mes !== today().slice(0, 7)) { S.mes = today().slice(0, 7); await loadMes(); }
    if (!S.hist || S.histKey !== S.movs.length + '|' + today()) await loadHist();
    const contexto = contextoIA(), clave = S.mes + '|' + S.movs.length + '|' + today();
    const cache = JSON.parse(localStorage.getItem('h-res') || 'null');
    if (resumen && cache?.clave === clave) texto = cache.texto;
    else {
      const { data, error } = await sb.functions.invoke('preguntale', { body: { modo: resumen ? 'resumen' : 'chat', pregunta, historial, contexto, quien: S.yo?.nombre || '' } });
      err = data?.error; if (error && !err) { try { err = (await error.context.json()).error; } catch { err = error.message; } }
      texto = data?.texto;
      if (resumen && texto) localStorage.setItem('h-res', JSON.stringify({ clave, texto }));
    }
  } catch (e) { err = e.message; }
  S.iaOcupado = false;
  if (texto) S.chat.push({ rol: 'ia', texto }); else S.chat.pop();
  guardarChat();
  if (S.tab !== 'ia') return;
  vIA(v);
  if (!texto) { $('#ia-chat').insertAdjacentHTML('beforeend', `<div class="burbuja ia error">No pude responder ahora (${esc(err || 'sin respuesta')}). Intenta de nuevo en un momento.</div>`); if (pregunta) $('#ia-q').value = pregunta; }
}
// Resumen en texto de todo lo que la app sabe, para que el asistente responda con datos reales.
function contextoIA() {
  const hoy = today(), mAct = hoy.slice(0, 7), mAnt = mesMover(mAct, -1), d = +hoy.slice(8);
  const L = [], cat = id => nom(S.categorias, id) || 'Sin categoría', n = x => Math.round(+x || 0);
  const diasMes = new Date(+mAct.slice(0, 4), +mAct.slice(5), 0).getDate();
  L.push(`Hoy: ${hoy} (día ${d} de ${diasMes}). Mes actual: ${MESES[+mAct.slice(5) - 1]} ${mAct.slice(0, 4)}.`);
  L.push(`Personas: ${S.personas.map(p => p.nombre).join(', ')}.`);
  L.push('Ámbitos: hogar = gastos de la casa; catalogo = negocio de catálogo de Ángela; empresa = empresa (aparte).');
  const t = totales(S.movs);
  L.push(`\n## Mes actual (todos los ámbitos)\nIngresos ${n(t.ingreso)}, gastos ${n(t.gasto)}, ahorro ${n(t.ahorro)}, retiros de efectivo ${n(t.retiro)}, saldo del mes ${n(t.saldo)}.`);
  const porAmb = {}; S.movs.forEach(x => { const a = x.ambito || 'hogar', o = porAmb[a] = porAmb[a] || { ingreso: 0, gasto: 0 }; if (o[x.tipo] != null) o[x.tipo] += +x.valor; });
  L.push('Por ámbito: ' + Object.entries(porAmb).map(([a, o]) => `${a}: ingresos ${n(o.ingreso)}, gastos ${n(o.gasto)}`).join('; ') + '.');
  L.push('Ingresos por persona: ' + S.personas.map(p => `${p.nombre} ${n(S.movs.filter(x => x.tipo === 'ingreso' && x.persona_id === p.id).reduce((s, x) => s + +x.valor, 0))}`).join(', ') + '.');
  // Historial 6 meses
  const meses = [5, 4, 3, 2, 1, 0].map(i => mesMover(mAct, -i)), pm = {}, pc = {};
  (S.hist || []).forEach(x => { const m = x.fecha.slice(0, 7); const o = pm[m] = pm[m] || { ingreso: 0, gasto: 0, ahorro: 0, hastaHoy: 0 }; if (o[x.tipo] == null) return; o[x.tipo] += +x.valor; if (x.tipo === 'gasto') { if (+x.fecha.slice(8) <= d) o.hastaHoy += +x.valor; const k = m + '|' + cat(x.categoria_id); pc[k] = (pc[k] || 0) + +x.valor; } });
  L.push('\n## Últimos 6 meses (ingresos / gastos / ahorro / gasto hasta el mismo día del mes)');
  meses.forEach(m => { const o = pm[m] || { ingreso: 0, gasto: 0, ahorro: 0, hastaHoy: 0 }; L.push(`${m}: ${n(o.ingreso)} / ${n(o.gasto)} / ${n(o.ahorro)} / ${n(o.hastaHoy)}`); });
  L.push('\n## Gasto por categoría (mes actual | mes pasado | tope mensual si tiene)');
  S.categorias.filter(c => c.tipo === 'gasto').map(c => [c, pc[mAct + '|' + c.nombre] || 0, pc[mAnt + '|' + c.nombre] || 0]).filter(([c, a, b]) => a || b || c.tope).sort((x, y) => y[1] - x[1])
    .forEach(([c, a, b]) => L.push(`${c.nombre}: ${n(a)} | ${n(b)}${c.tope ? ' | tope ' + n(c.tope) : ''}`));
  L.push('\nCategorías por mes (últimos 6 meses): ' + Object.entries(pc).filter(([k]) => k.slice(0, 7) !== mAct).map(([k, v]) => `${k.replace('|', ' ')} ${n(v)}`).join('; '));
  L.push('\n## Plata disponible por cuenta (saldo calculado)');
  S.cuentas.filter(c => c.activa !== false).forEach(c => { const s = saldoCuenta(c); L.push(`${c.nombre} (${c.tipo || 'cuenta'}${c.persona_id ? ', de ' + nom(S.personas, c.persona_id) : ''}): ${s == null ? 'sin saldo inicial' : n(s)}`); });
  if (S.mes === mAct) {
    const { obl, pagadas } = estadoOblig();
    L.push('\n## Pagos fijos del mes (obligaciones)');
    obl.forEach(o => { const v = diaVence(o), ok = pagadas.has(o.id); L.push(`${o.nombre}: ${n(o.valor)}, día ${v || '?'}, ${ok ? 'PAGADO' : v && v < d ? 'ATRASADO' : 'pendiente'}${o.pagada_hasta ? ', pagado por adelantado hasta ' + o.pagada_hasta : ''}`); });
  }
  if (S.diezmo) L.push(`\nDiezmo: se entrega el primer sábado del mes = 10% de los ingresos del hogar del mes anterior. Este mes: ${n(S.diezmo.total)} (ya dado ${n(S.diezmo.dado)}). Lo que va del mes daría para el próximo: ${n(S.diezmo.prox)}.`);
  L.push('\n## Deudas activas (saldo estimado hoy; tasa efectiva anual)');
  S.deudas.filter(x => x.activa).forEach(x => L.push(`${x.nombre}: saldo ${n(saldoDeuda(x))}, cuota ${x.cuota ? n(x.cuota) : '?'}, tasa ${x.tasa_ea ? x.tasa_ea + '% EA' : 'sin dato'}, día de pago ${x.dia_pago || '?'}, ámbito ${x.ambito || 'hogar'}${x.persona_id ? ', titular ' + nom(S.personas, x.persona_id) : ''}${x.nota ? ', nota: ' + x.nota : ''}`));
  L.push('\n## Movimientos del mes actual (fecha | tipo | valor | categoría | descripción | persona | cuenta | ámbito)');
  S.movs.slice(0, 250).forEach(x => L.push(`${x.fecha} | ${x.tipo} | ${n(x.valor)} | ${x.categoria_id ? cat(x.categoria_id) : '-'} | ${x.descripcion || ''} | ${nom(S.personas, x.persona_id)} | ${nom(S.cuentas, x.cuenta_id)} | ${x.ambito || 'hogar'}`));
  L.push(contextoMercado());
  return L.join('\n');
}
// Mercado para el asistente: compras por tienda, precios por producto y tienda, comparables e historial de precios pagados.
function contextoMercado() {
  const L = ['IMPORTANTE: la familia es VEGETARIANA (come huevo, nada de carne de res, cerdo, pollo, pescado ni embutidos de carne). Nunca recomiendes productos con carne; si un precio o comparación es de un producto con carne, ignóralo.'], n = x => Math.round(+x || 0), lst = id => byId(S.listas, id);
  const tiendaDe = x => lst(x.lista_id)?.tienda || byId(S.productos, x.producto_id)?.tienda || 'sin tienda';
  const compras = S.items.filter(x => x.comprado || lst(x.lista_id)?.cerrada);
  L.push('\n## Mercado: compras por lista (fecha | lista | tienda | total comprado | presupuesto)');
  S.listas.slice(0, 15).forEach(l => { const t = compras.filter(x => x.lista_id === l.id).reduce((s, x) => s + x.cantidad * x.precio, 0); L.push(`${l.fecha || ''} | ${l.nombre} | ${l.tienda || '-'} | ${n(t)} | ${+l.presupuesto ? n(l.presupuesto) : '-'}${l.cerrada ? '' : ' (abierta)'}`); });
  const porT = {}; compras.forEach(x => { const t = tiendaDe(x), o = porT[t] = porT[t] || { v: 0, k: 0 }; o.v += x.cantidad * x.precio; o.k++; });
  L.push('Total comprado por tienda (todas las listas): ' + Object.entries(porT).sort((a, b) => b[1].v - a[1].v).map(([t, o]) => `${t} ${n(o.v)} (${o.k} productos)`).join('; '));
  const multi = gruposComparables();
  L.push('\n## Mismo producto en varias tiendas (precio actual por unidad, de más barato a más caro)');
  L.push(multi.length ? multi.map(G => `${G.arr[0].grupo || G.arr[0].nombre}${G.porB ? ' (comparado por ' + G.txt + ')' : G.arr[0].unidad ? ' (' + G.arr[0].unidad + ')' : ''}: ` + G.arr.map(p => `${p.tienda || '?'} ${n(p.precio)}${G.porB ? ' = ' + n(G.val(p)) + '/' + G.txt : ''} [${p.nombre}]`).join(' < ')).join('\n') : 'Ninguno todavía: solo hay comparación cuando el mismo producto se registra en dos tiendas (o se les pone el mismo "Comparar con").');
  L.push('\n## Productos (nombre | categoría | tienda | precio actual | unidad | precios pagados antes: fecha tienda precio)');
  S.productos.slice(0, 400).forEach(p => {
    const h = S.items.filter(x => x.producto_id === p.id && (x.comprado || lst(x.lista_id)?.cerrada)).map(x => `${lst(x.lista_id)?.fecha || '?'} ${tiendaDe(x)} ${n(x.precio)}`).sort().reverse().slice(0, 4);
    L.push(`${p.nombre} | ${p.categoria || ''} | ${p.tienda || '-'} | ${n(p.precio)} | ${p.unidad || ''}${h.length ? ' | ' + h.join(', ') : ''}`);
  });
  const rw = ahorroRecs().slice(0, 40); if (rw.length) { L.push('\n## Precios en internet (D1, Jumbo, Olímpica, Supermú, Mundo Huevo; revisados cada 3 días). Producto [veces comprado]: tienda precio (presentación)'); rw.forEach(r => L.push(`${r.p.nombre} [${r.veces}] (ellos pagan ${n(r.p.precio)} en ${r.p.tienda || '?'}): ` + r.m.todas.map(w => `${TIENDAS_WEB[w.tienda]} ${n(w.precio)} (${w.nombre_web})`).join(' < '))); }
  return L.join('\n');
}

// ---------- ¿Está barato? (en la tienda) ----------
// Foto de la etiqueta (Claude Haiku 5.5, muy barato) o nombre y precio escritos; compara con el catálogo y el historial.
const normN = t => String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, ' ');
function parecidos(nombre, iguales = []) {
  const ws = normN(nombre).split(/\s+/).filter(w => w.length > 2); const ig = new Set(iguales.map(normN));
  return S.productos.map(p => { const pw = normN(p.nombre); const sc = ig.has(pw) ? 2 : ws.length ? ws.filter(w => pw.includes(w)).length / ws.length : 0; return { p, sc }; })
    .filter(x => x.sc >= 0.6 && +x.p.precio).sort((a, b) => b.sc - a.sc || a.p.precio - b.p.precio).slice(0, 8).map(x => x.p);
}
async function leerEtiqueta(f, varios) {
  const imagen = await achicar(f, varios ? 1600 : 1024);
  const { data, error } = await sb.functions.invoke('leer-etiqueta', { body: { imagen, tipo: 'image/jpeg', productos: [...new Set(S.productos.map(p => p.nombre))], ...(varios ? { varios: true } : {}) } });
  let msg = data?.error; if (error && !msg) { try { msg = (await error.context.json()).error; } catch { msg = error.message; } }
  if (msg) throw new Error(msg);
  return data || {};
}
function fotoEtiqueta(L) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.capture = 'environment';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    toast('Leyendo el precio…');
    try {
      estaBarato(L, await leerEtiqueta(f));
    } catch (e) { toast('No pude leer la foto: ' + e.message); estaBarato(L, {}); }
  };
  inp.click();
}
// Guarda (o actualiza) el producto con el precio de esa tienda, ligado al más parecido (base) para que la comparación lo agrupe.
async function guardarPrecio({ nombre, precio, tienda, tamano, unidad, categoria }, base) {
  await asegurarTienda(tienda);
  const now = new Date().toISOString();
  let pr = S.productos.find(p => normN(p.nombre) === normN(nombre) && normN(p.tienda) === normN(tienda)) || S.productos.find(p => normN(p.nombre) === normN(nombre) && (!p.tienda || !+p.precio));
  if (pr) { const upd = { precio, tienda, actualizado: now, ...(tamano ? { tamano } : {}) }; await q(sb.from('productos').update(upd).eq('id', pr.id)); Object.assign(pr, upd); }
  else {
    pr = { id: 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5), nombre, precio, unidad: unidad || base?.unidad || 'und', categoria: base?.categoria || categoria || 'Despensa', tienda, tamano: tamano || null, grupo: base ? (base.grupo || base.nombre) : '', actualizado: now };
    await q(sb.from('productos').insert(pr)); S.productos.push(pr);
  }
  return pr;
}
// Varias fotos de la galería (tomadas antes, en una o varias tiendas): se leen, se revisan juntas y se guardan los precios.
function fotosGaleria() {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*'; inp.multiple = true;
  inp.onchange = () => { if (inp.files.length) revisarFotos([...inp.files]); };
  inp.click();
}
async function revisarFotos(fotos) {
  const F = $('#dlg-form'), urls = fotos.map(f => URL.createObjectURL(f)), filas = [];
  let leidas = 0, guardando = false, aviso = '';
  F.innerHTML = `<h3 style="margin-top:0">🖼️ Precios de tus fotos</h3>
  <label>¿De qué tienda son?</label><input id="fg-t" list="dl-fg" placeholder="Ej: Mundo Huevo"><datalist id="dl-fg">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist>
  <p class="small muted" style="margin:4px 0 0">Si una foto es de otra tienda, cámbiala abajo en ese producto.</p>
  <p id="fg-est" style="margin:12px 0 4px"></p><div id="fg-lista"></div><p id="fg-msg" class="neg" role="alert" style="margin:10px 0 0"></p>
  <div class="row between" style="margin-top:14px"><button type="button" class="btn" id="fg-x">Cancelar</button><button type="button" class="btn primary" id="fg-ok">Guardar precios</button></div>`;
  const cont = $('#fg-lista'), abierta = () => cont.isConnected && $('#dlg').open;
  const tiendaDe = r => r.tienda.trim() || $('#fg-t').value.trim();
  const estado = () => {
    const listo = leidas === fotos.length;
    $('#fg-est').innerHTML = listo ? `<b>${filas.length} precio${filas.length === 1 ? '' : 's'}</b> para revisar` : `Leyendo fotos… <b>${leidas} de ${fotos.length}</b>`;
    $('#fg-ok').disabled = !listo || guardando || !filas.length; $('#fg-msg').textContent = aviso;
  };
  // Cuánto cuesta lo mismo en otra tienda (por kilo/litro/unidad si se puede).
  const compara = r => {
    if (!r.nombre || !r.precio) return r.error ? `<span class="neg">${esc(r.error)}. Escríbelo o quítalo.</span>` : '<span class="neg">Falta el producto o el precio.</span>';
    const yo = ppb(r), mia = normN(tiendaDe(r)), otras = parecidos(r.nombre, r.iguales).filter(p => normN(p.tienda) !== mia);
    const porB = yo ? otras.filter(p => ppb(p)?.tipo === yo.tipo) : [], usar = porB.length ? porB : otras;
    if (!usar.length) return '<span class="muted">Aún no lo tengo en otra tienda.</span>';
    const v = p => porB.length ? ppb(p).v : +p.precio, min = usar.reduce((a, b) => v(a) <= v(b) ? a : b), u = porB.length ? ' por ' + yo.txt : '';
    return v(min) < v(r) ? `🔴 Más barato en ${esc(min.tienda || 'otra tienda')}: ${fmt(v(min))}${u} (aquí ${fmt(v(r))})` : `🟢 Buen precio: ${fmt(v(r))}${u}, en ${esc(min.tienda || 'otra tienda')} ${fmt(v(min))}`;
  };
  const refrescar = () => cont.querySelectorAll('[data-cmp]').forEach(el => { const r = filas.find(x => x.id === +el.dataset.cmp); if (r) el.innerHTML = compara(r); });
  const agregar = r => {
    const el = document.createElement('div'); el.className = 'fg-it'; r.el = el;
    el.innerHTML = `<a href="${urls[r.foto]}" target="_blank" rel="noopener"><img src="${urls[r.foto]}" alt="Ver foto ${r.foto + 1}"></a><div class="fg-c">
      <input data-k="nombre" aria-label="Producto" placeholder="Producto" value="${esc(r.nombre)}">
      <div class="row"><input data-k="precio" aria-label="Precio" inputmode="numeric" placeholder="Precio" value="${r.precio || ''}"><input data-k="tamano" aria-label="Tamaño" placeholder="Tamaño" value="${esc(r.tamano)}"></div>
      <div class="row"><input data-k="tienda" aria-label="Otra tienda" list="dl-fg" placeholder="Otra tienda"><button type="button" class="btn sm" data-quitar>Quitar</button></div>
      <div class="small" data-cmp="${r.id}"></div></div>`;
    el.querySelectorAll('[data-k]').forEach(i => i.oninput = () => { r[i.dataset.k] = i.dataset.k === 'precio' ? Number(i.value.replace(/[^\d]/g, '')) || 0 : i.value; if (i.dataset.k === 'nombre') r.iguales = []; refrescar(); });
    el.querySelector('[data-quitar]').onclick = () => { if (guardando) return; filas.splice(filas.indexOf(r), 1); el.remove(); estado(); };
    // Los lectores terminan en desorden: se ubica según el orden de las fotos.
    const sig = filas.find(x => x.foto > r.foto); if (sig) { filas.splice(filas.indexOf(sig), 0, r); cont.insertBefore(el, sig.el); } else { filas.push(r); cont.appendChild(el); }
  };
  let n = 0;
  const fila = (foto, d = {}, error = '') => agregar({ id: ++n, foto, nombre: d.nombre || '', precio: Math.round(d.precio || 0), tamano: d.tamano || '', unidad: d.unidad, categoria: d.categoria, iguales: d.iguales || [], tienda: '', error });
  $('#fg-t').oninput = refrescar;
  $('#fg-x').onclick = () => $('#dlg').close();
  $('#dlg').addEventListener('close', () => urls.forEach(u => URL.revokeObjectURL(u)), { once: true });
  $('#fg-ok').onclick = async () => {
    const listas = filas.filter(r => r.nombre.trim() && r.precio);
    aviso = !listas.length ? 'Falta el producto o el precio.' : listas.some(r => !tiendaDe(r)) ? 'Escribe de qué tienda son las fotos.' : '';
    if (aviso) { estado(); if (listas.length) $('#fg-t').focus(); return; }
    guardando = true; estado(); let ok = 0;
    try {
      for (const r of listas) {
        const nombre = r.nombre.trim();
        await guardarPrecio({ ...r, nombre, tienda: tiendaDe(r), tamano: r.tamano.trim() }, parecidos(nombre, r.iguales)[0]);
        ok++; filas.splice(filas.indexOf(r), 1); r.el.remove();
      }
    } catch (e) { aviso = `Guardé ${ok}, pero falló el resto: ${e.message}. Toca Guardar otra vez.`; }
    guardando = false; render();
    if (!abierta()) return;
    if (!filas.length) { $('#dlg').close(); return toast(`${ok} precio${ok === 1 ? '' : 's'} guardado${ok === 1 ? '' : 's'} para comparar`); }
    aviso ||= `Guardé ${ok}. A los que quedan les falta el producto o el precio.`; estado(); refrescar();
  };
  estado(); $('#dlg').showModal();
  // De a 3 fotos a la vez, para que muchas no se demoren ni saturen.
  let sigFoto = 0;
  const lector = async () => {
    while (sigFoto < fotos.length && abierta()) {
      const i = sigFoto++; let ds = [], error = 'No encontré un precio en esta foto';
      try { const d = await leerEtiqueta(fotos[i], true); ds = (d.productos || [d]).filter(x => x.nombre || x.precio); } catch (e) { error = 'No pude leer esta foto: ' + e.message; }
      if (!abierta()) return;
      if (ds.length) ds.forEach(d => fila(i, d)); else fila(i, {}, error);
      leidas++; estado(); refrescar();
    }
  };
  await Promise.all([lector(), lector(), lector()]);
}
function estaBarato(L, d) {
  const F = $('#dlg-form');
  F.innerHTML = `<h3 style="margin-top:0">💲 ¿Está barato?</h3>
  <label>Producto</label><input id="eb-n" list="dl-eb" placeholder="Ej: Arroz Diana 1 kg" value="${esc(d.nombre || '')}"><datalist id="dl-eb">${[...new Set(S.productos.map(p => p.nombre))].map(n => `<option value="${esc(n)}">`).join('')}</datalist>
  <div class="row"><div style="flex:1"><label>Precio aquí</label><input id="eb-p" inputmode="numeric" value="${d.precio ? Math.round(d.precio) : ''}"></div><div style="flex:1"><label>Tamaño <span class="muted small">(opc.)</span></label><input id="eb-z" placeholder="500 g, 1 L" value="${esc(d.tamano || '')}"></div></div><div class="row"><div style="flex:1"><label>Tienda</label><input id="eb-t" list="dl-lt2" value="${esc(L.tienda || '')}" placeholder="¿Dónde estás?"><datalist id="dl-lt2">${S.tiendas.map(t => `<option value="${esc(t.nombre)}">`).join('')}</datalist></div></div>
  <div id="eb-res" style="margin-top:12px"></div>
  <div class="row between" style="margin-top:14px;flex-wrap:wrap;gap:6px"><button type="button" class="btn" id="eb-x">Cerrar</button><div class="row" style="gap:6px"><button type="button" class="btn" id="eb-g">Guardar precio</button>${L.cerrada ? '' : '<button type="button" class="btn primary" id="eb-c">Al carro 🛒</button>'}</div></div>`;
  $('#dlg').showModal();
  const val = () => ({ nombre: $('#eb-n').value.trim(), precio: Number($('#eb-p').value.replace(/[^\d]/g, '')) || 0, tienda: $('#eb-t').value.trim(), tamano: $('#eb-z').value.trim() });
  let match = [];
  const pinta = () => {
    const { nombre, precio, tienda, tamano } = val(); const r = $('#eb-res');
    const yo = ppb({ nombre, precio, tamano, unidad: d.unidad }), cv = p => { const o = ppb(p); return yo && o && o.tipo === yo.tipo ? o.v : +p.precio; }, mio = () => (yo && otras.some(p => ppb(p)?.tipo === yo.tipo)) ? yo.v : precio, por = () => yo && min && ppb(min)?.tipo === yo.tipo ? ' por ' + yo.txt : '';
    if (!nombre) { r.innerHTML = '<p class="small muted">Escribe el producto (o elige uno de la lista) y su precio.</p>'; match = []; return; }
    match = parecidos(nombre, d.iguales);
    const otras = match.filter(p => normN(p.tienda) !== normN(tienda));
    const hist = S.items.filter(x => match.some(p => p.id === x.producto_id) && (x.comprado || byId(S.listas, x.lista_id)?.cerrada)).map(x => ({ x, l: byId(S.listas, x.lista_id), p: byId(S.productos, x.producto_id) })).sort((a, b) => (b.l?.fecha || '').localeCompare(a.l?.fecha || '')).slice(0, 4);
    const min = otras.length ? otras.reduce((a, b) => cv(a) <= cv(b) ? a : b) : null;
    let ver = '';
    if (!precio) ver = '<p class="small muted">Escribe el precio que ves para compararlo.</p>';
    else if (!match.length) ver = '<div class="semaforo gris card" style="margin:0"><b>🤔 No lo tengo registrado en otra tienda.</b><p class="small">Guarda el precio y la próxima vez te digo si está barato.</p></div>';
    else if (min && cv(min) < mio()) ver = `<div class="card semaforo mal" style="margin:0"><b>🔴 En ${esc(min.tienda || 'otra tienda')} está a ${fmt(cv(min))}${por()}</b><p class="small">Aquí sale ${fmt(mio() - cv(min))}${por()} más caro (${Math.round((mio() - cv(min)) / cv(min) * 100)}%)${por() ? `: aquí ${fmt(mio())}${por()}` : ''}.</p></div>`;
    else ver = `<div class="card semaforo bien" style="margin:0"><b>🟢 Buen precio</b><p class="small">${min ? `Es igual o más barato que en ${esc(min.tienda || 'otras tiendas')} (${fmt(cv(min))}${por()}).` : 'No lo tienen más barato en otra tienda.'}</p></div>`;
    r.innerHTML = ver + (match.length ? `<div class="list small" style="margin-top:8px">${match.map(p => `<div class="it"><span>${esc(p.nombre)} · ${esc(p.tienda || '?')}</span><b class="${precio && cv(p) < mio() ? 'pos' : ''}">${fmt(p.precio)}${ppbTxt(p)}</b></div>`).join('')}</div>` : '')
      + (hist.length ? `<p class="small muted" style="margin:6px 0 0">Lo que pagaron antes: ${hist.map(h => `${h.l?.fecha || ''} ${esc(h.l?.tienda || h.p?.tienda || '')} ${fmt(h.x.precio)}`).join(' · ')}</p>` : '');
  };
  ['eb-n', 'eb-p', 'eb-t', 'eb-z'].forEach(id => $('#' + id).oninput = pinta); pinta();
  $('#eb-x').onclick = () => $('#dlg').close();
  const guardar = async () => {
    const { nombre, precio, tienda, tamano } = val();
    if (!nombre || !precio) { toast('Falta el producto o el precio'); return null; }
    if (!tienda) { toast('Escribe en qué tienda estás'); return null; }
    if (L.tienda !== tienda && !L.cerrada) { L.tienda = tienda; await sb.from('listas').update({ tienda }).eq('id', L.id); }
    const pr = await guardarPrecio({ ...d, nombre, precio, tienda, tamano }, match[0]);
    const it = S.items.find(x => x.lista_id === L.id && x.producto_id === pr.id && !+x.precio);
    if (it) { it.precio = precio; await sb.from('lista_items').update({ precio }).eq('lista_id', L.id).eq('producto_id', pr.id); }
    return pr;
  };
  $('#eb-g').onclick = async () => { if (await guardar()) { $('#dlg').close(); toast('Precio guardado'); render(); } };
  if ($('#eb-c')) $('#eb-c').onclick = async () => {
    const pr = await guardar(); if (!pr) return;
    const e0 = S.items.find(x => x.lista_id === L.id && x.producto_id === pr.id);
    const row = { lista_id: L.id, producto_id: pr.id, cantidad: e0 ? +e0.cantidad : 1, comprado: true, precio: pr.precio };
    await q(sb.from('lista_items').upsert(row)); if (e0) Object.assign(e0, row); else S.items.push(row);
    $('#dlg').close(); toast('Echado al carro 🛒'); render();
  };
}
// Producto sin precio: al marcarlo en el carro se pide el precio y queda guardado para esa tienda.
async function pedirPrecio(L, x) {
  const pr = byId(S.productos, x.producto_id);
  const r = await pedir(`¿Cuánto cuesta ${pr?.nombre || 'este producto'}?`, [{ label: `Precio${L.tienda ? ' en ' + L.tienda : ''} (por unidad)`, valor: '', num: true }]);
  const precio = r && Number(String(r[0]).replace(/[^\d]/g, '')); if (!precio) return false;
  x.precio = precio; await q(sb.from('lista_items').update({ precio }).eq('lista_id', L.id).eq('producto_id', x.producto_id));
  if (pr && !+pr.precio) { const upd = { precio, actualizado: new Date().toISOString(), ...(pr.tienda || !L.tienda ? {} : { tienda: L.tienda }) }; Object.assign(pr, upd); await q(sb.from('productos').update(upd).eq('id', pr.id)); }
  return true;
}
