/*!
 * app.js — telas do orçamento (Thiago Faz Frete)
 * Depende de carga.js (cálculo de carga) e simulador.js (desenho da Saveiro).
 */
"use strict";
/* ====================================================================
   CONFIGURAÇÃO — valores do negócio (ajuste aqui)
   ==================================================================== */
const CONFIG = {
  whatsapp: "5521994460203",
  chavePix: "37453675000104",
  pixNome: "THIAGO FAZ FRETE",   // até 25 letras, sem acento (use o nome do CNPJ)
  pixCidade: "RIO DE JANEIRO",
  coordBase: { lat: -22.8617, lon: -43.2974 }, // Rua Mário Ferreira, 131, Engenho da Rainha
  precoCombustivel: 6.59,
  consumoKmPorLitro: 5,
  fatorPadrao: 4,
  valorPorAjudante: 100,
  valorMinimoFrete: 80,
  taxaPorViagemExtra: 0,        // valor fixo opcional por viagem extra (além dos km)
  ajudanteCobraPorViagem: false, // true = ajudante cobrado de novo em cada viagem extra
  // Cobrança pela carga (além do deslocamento). Valores sugeridos: ajuste à vontade.
  // Cada item paga pelo seu tamanho (porte). Material solto (entulho) paga só pelo peso.
  cobrancaPorItem: {
    pequeno: { valor: 2, nome: "pequeno", exemplo: "caixa, micro-ondas", ateVolumeM3: 0.10, ateComprimentoM: 1.0 },
    medio:   { valor: 5, nome: "médio",   exemplo: "fogão, cano, chapa",  ateVolumeM3: 0.50, ateComprimentoM: 3.0 },
    grande:  { valor: 10, nome: "grande", exemplo: "geladeira, colchão, moto" }
  },
  // Peso: os primeiros quilos já estão no preço; acima disso, cobra por kg
  cobrancaPorPeso: { franquiaKg: 100, valorPorKg: 0.15 },
  // Acréscimo por unidade de itens que pedem cuidado extra (só cobra se o item for na Saveiro)
  acrescimoPorItem: {
    geladeira_grande: { valor: 30, texto: "Cuidado extra com geladeira duplex" }
  },
  bbox: [-43.85, -23.10, -42.90, -22.55], // área de busca de endereços (Grande Rio)
  cartoKey: "cb1_5snx_1_beb10524055d61f156037d99" // chave do mapa CARTO (restrinja ao seu domínio no painel da CARTO)
};
const VEICULO = new Carga.Veiculo(); // Saveiro Trendline 2020 CS (medidas e fontes em carga.js)

/* ==================================================================== */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const reais = v => v.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const km1 = v => v.toFixed(1).replace(".", ",");
const num = (v, c = 2) => v.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: c });
const kg = v => num(v, v < 10 ? 1 : 0) + "\u00a0kg";
const minusc1 = s => s.charAt(0).toLowerCase() + s.slice(1);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MODELOS = new Map(Carga.CATALOGO.map(m => [m.tipo, m]));
const NIVEL_TXT = { compativel: "Cabe", ressalva: "Cabe com cuidados", avaliacao: "Precisa de avaliação", incompativel: "Não cabe" };
const NIVEL_SIMB = { compativel: "✓", ressalva: "!", avaliacao: "?", incompativel: "✕" }; // símbolo + texto: nunca só cor

const estado = {
  passo: 0,
  origem: { texto: "", coord: null },
  destino: { texto: "", coord: null },
  rota: null,
  aba: "civil",
  filtro: "todos",
  selecao: new Map(),   // uid → { uid, tipo, rotulo, comprimento, largura, altura, peso, pesoMin, pesoMax, qtd }
  plano: null,
  codigo: null,
  viagemVista: 0,
  idsVistos: new Set(),
  busca: "",
  zoom: null,          // null = automático (caçamba de perto no celular)
  ultimaAcao: ""
};

/* ====================================================================
   REDE
   ==================================================================== */
async function buscarJSON(url, tempo = 12000, tentativas = 1) {
  for (let i = 0; i <= tentativas; i++) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), tempo);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (r.ok) return await r.json();
      if (r.status !== 429 && r.status < 500) throw new Error("HTTP " + r.status);
    } catch (e) { if (i === tentativas) throw e; }
    finally { clearTimeout(t); }
    await new Promise(res => setTimeout(res, 1200));
  }
  throw new Error("sem resposta");
}
function nomeDoLugar(p) {
  const rua = p.street ? p.street + (p.housenumber ? ", " + p.housenumber : "") : "";
  const principal = (p.name && p.name !== p.street) ? p.name : (rua || p.name || p.district || p.city || "");
  const resto = [rua !== principal ? rua : "", p.district || p.locality || "", p.city || ""]
    .filter((v, i, a) => v && v !== principal && a.indexOf(v) === i);
  return { principal, resto: resto.join(", ") };
}
async function procurarEndereco(texto, limite = 6) {
  const [a, b, c, d] = CONFIG.bbox;
  const dados = await buscarJSON(`https://photon.komoot.io/api/?q=${encodeURIComponent(texto)}&limit=${limite}&lat=-22.90&lon=-43.30&bbox=${a},${b},${c},${d}`, 8000, 0);
  return (dados.features || []).map(f => {
    const n = nomeDoLugar(f.properties || {});
    return { ...n, props: f.properties || {}, texto: [n.principal, n.resto].filter(Boolean).join(", "), coord: { lon: f.geometry.coordinates[0], lat: f.geometry.coordinates[1] } };
  }).filter(r => r.principal);
}
async function enderecoDoPonto(lat, lon) {
  const dados = await buscarJSON(`https://photon.komoot.io/reverse?lat=${lat}&lon=${lon}&limit=1`, 8000, 0);
  const f = (dados.features || [])[0];
  if (!f) return null;
  const n = nomeDoLugar(f.properties || {});
  return [n.principal, n.resto].filter(Boolean).join(", ");
}
/* Rota completa da Saveiro: base → retirada → entrega → base */
async function calcularRota(o, d) {
  const b = CONFIG.coordBase;
  const pontos = [b, o, d, b].map(p => `${p.lon},${p.lat}`).join(";");
  const dados = await buscarJSON(`https://router.project-osrm.org/route/v1/driving/${pontos}?overview=false&steps=true&geometries=geojson`, 15000, 1);
  if (dados.code !== "Ok" || !dados.routes || !dados.routes.length) throw new Error("rota");
  const r = dados.routes[0], trecho = r.legs[1];
  const linha = [];
  trecho.steps.forEach(s => s.geometry.coordinates.forEach(c => linha.push([c[1], c[0]])));
  return { kmCircuito: r.distance / 1000, kmTrecho: trecho.distance / 1000, minTrecho: Math.round(trecho.duration / 60), linha };
}

/* ====================================================================
   PREÇO — fórmula original + viagens extras + acréscimos por item
   Cada viagem extra = voltar da entrega à retirada e ir de novo
   (2 × o trajeto A→B), pelo mesmo valor por km.
   ==================================================================== */
const valorPorKm = () => CONFIG.precoCombustivel / CONFIG.consumoKmPorLitro * CONFIG.fatorPadrao;
function calcularPreco() {
  if (!estado.rota || !estado.plano || !estado.plano.totalViagens) return null;
  const viagens = estado.plano.totalViagens;
  const kmExtra = (viagens - 1) * 2 * estado.rota.kmTrecho;
  const km = Math.max(1, Math.round((estado.rota.kmCircuito + kmExtra) * 10) / 10);
  const custoKm = km * valorPorKm();
  const transporte = Math.max(custoKm, CONFIG.valorMinimoFrete);
  const taxaExtra = (viagens - 1) * CONFIG.taxaPorViagemExtra;
  const nAjud = ajudantes();
  const ajud = nAjud * CONFIG.valorPorAjudante * (CONFIG.ajudanteCobraPorViagem ? viagens : 1);
  // Acréscimos: contados uma vez por unidade que vai na Saveiro
  const acrescimos = [];
  const cont = {};
  estado.plano.viagens.forEach(v => v.alocados.forEach(a => { cont[a.tipo] = (cont[a.tipo] || 0) + 1; }));
  for (const [tipo, regra] of Object.entries(CONFIG.acrescimoPorItem)) {
    if (cont[tipo]) acrescimos.push({ texto: regra.texto, qtd: cont[tipo], valor: cont[tipo] * regra.valor });
  }
  const totalAcresc = acrescimos.reduce((t, a) => t + a.valor, 0);
  // Itens por porte
  const portes = { pequeno: 0, medio: 0, grande: 0 };
  estado.plano.viagens.forEach(v => v.alocados.forEach(a => { const p = porteDe(a); if (p) portes[p]++; }));
  const itensValor = Object.entries(portes).reduce((t, [p, n]) => t + n * CONFIG.cobrancaPorItem[p].valor, 0);
  const itensQtd = portes.pequeno + portes.medio + portes.grande;
  // Peso
  const pesoKg = estado.plano.pesoTotal;
  const pesoCobrado = Math.max(0, pesoKg - CONFIG.cobrancaPorPeso.franquiaKg);
  const pesoValor = pesoCobrado * CONFIG.cobrancaPorPeso.valorPorKg;
  return { viagens, km, kmExtra, custoKm, transporte, usouMinimo: custoKm < CONFIG.valorMinimoFrete, taxaExtra, ajud, nAjud, acrescimos,
    portes, itensQtd, itensValor, pesoKg, pesoCobrado, pesoValor,
    total: Math.ceil(transporte + taxaExtra + itensValor + pesoValor + ajud + totalAcresc) };
}
const ajudantes = () => +($("input[name=ajud]:checked")?.value || 0);
/** Porte de um item já colocado na Saveiro (null = material solto, cobrado só pelo peso). */
function porteDe(a) {
  if (MODELOS.get(a.tipo)?.granel) return null;
  const d = a.dimensoes, vol = d.comprimento * d.largura * d.altura, maior = Math.max(d.comprimento, d.largura, d.altura);
  const c = CONFIG.cobrancaPorItem;
  if (vol <= c.pequeno.ateVolumeM3 && maior <= c.pequeno.ateComprimentoM) return "pequeno";
  if (vol <= c.medio.ateVolumeM3 && maior <= c.medio.ateComprimentoM) return "medio";
  return "grande";
}

/* ====================================================================
   PIX (código "copia e cola" com valor)
   ==================================================================== */
const semAcento = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
function crc16(txt) {
  let crc = 0xFFFF;
  for (let i = 0; i < txt.length; i++) {
    crc ^= txt.charCodeAt(i) << 8;
    for (let j = 0; j < 8; j++) crc = (crc & 0x8000) ? ((crc << 1) ^ 0x1021) & 0xFFFF : (crc << 1) & 0xFFFF;
  }
  return crc.toString(16).toUpperCase().padStart(4, "0");
}
function codigoPix(valor, txid) {
  const f = (id, v) => id + String(v.length).padStart(2, "0") + v;
  const p = f("00", "01") + f("26", f("00", "br.gov.bcb.pix") + f("01", CONFIG.chavePix)) + f("52", "0000") + f("53", "986") +
    f("54", valor.toFixed(2)) + f("58", "BR") + f("59", semAcento(CONFIG.pixNome).slice(0, 25)) +
    f("60", semAcento(CONFIG.pixCidade).slice(0, 15)) + f("62", f("05", txid.replace(/[^A-Za-z0-9]/g, "").slice(0, 25))) + "6304";
  return p + crc16(p);
}

/* ====================================================================
   MAPA
   ==================================================================== */
let mapa, camadas = [];
function desenharMapa() {
  const o = estado.origem.coord, d = estado.destino.coord;
  $("#mapaBox").style.display = (o || d) ? "block" : "none";
  if (!(o || d) || !window.L) return;
  if (!mapa) {
    mapa = L.map("mapa", { scrollWheelZoom: false, attributionControl: true });
    L.tileLayer(`https://basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}.png?key=${CONFIG.cartoKey}`, {
      maxZoom: 19,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> © CARTO'
    }).addTo(mapa);
  }
  mapa.invalidateSize();
  camadas.forEach(c => mapa.removeLayer(c)); camadas = [];
  const pino = (cls, t) => L.divIcon({ className: "", html: `<div class="pino ${cls}">${t}</div>`, iconSize: [28, 28], iconAnchor: [14, 14] });
  if (estado.rota) camadas.push(L.polyline(estado.rota.linha, { color: "#1d6b39", weight: 5 }).addTo(mapa));
  if (o) camadas.push(L.marker([o.lat, o.lon], { icon: pino("a", "A"), title: "Retirada" }).addTo(mapa));
  if (d) camadas.push(L.marker([d.lat, d.lon], { icon: pino("b", "B"), title: "Entrega" }).addTo(mapa));
  const pts = estado.rota ? estado.rota.linha : [o, d].filter(Boolean).map(p => [p.lat, p.lon]);
  if (pts.length > 1) mapa.fitBounds(L.latLngBounds(pts), { padding: [30, 30], maxZoom: 15 });
  else mapa.setView(pts[0], 14);
  $("#distancia").textContent = estado.rota
    ? `Distância entre os endereços: ${km1(estado.rota.kmTrecho)} km (cerca de ${estado.rota.minTrecho} minutos de carro).`
    : (o && d ? "Calculando o caminho…" : "");
}

/* ====================================================================
   ENDEREÇOS (sugestões enquanto digita)
   A lista fica no fluxo da página e a barra "Próximo" some enquanto
   a pessoa digita, para nada cobrir as sugestões.
   ==================================================================== */
function prepararEndereco(chave) {
  const input = $("#" + chave), lista = $("#sug-" + chave), campo = $("#c-" + chave);
  let timer, resultados = [], marcado = -1, pedido = 0;
  const fechar = () => { lista.classList.remove("on"); marcado = -1; };
  const mostrar = () => {
    lista.innerHTML = resultados.length
      ? resultados.map((r, i) => `<button type="button" role="option" data-i="${i}" class="${i === marcado ? "hl" : ""}"><b>${esc(r.principal)}</b><small>${esc(r.resto || "Rio de Janeiro")}</small></button>`).join("")
      : '<div class="vazio">Não achamos. Tente escrever só o bairro.</div>';
    lista.classList.add("on");
  };
  const escolher = r => {
    input.value = r.texto;
    estado[chave] = { texto: r.texto, coord: r.coord, props: r.props || {} };
    // Se a sugestão já tem número, preenche o campo "Número"
    const num = $("#num-" + chave);
    if (r.props?.housenumber && !num.value.trim()) { num.value = r.props.housenumber; $("#c-num-" + chave).classList.remove("erro"); }
    campo.classList.remove("erro"); campo.classList.add("valido");
    fechar(); input.blur(); document.body.classList.remove("digitando"); enderecoMudou();
  };
  input.addEventListener("focus", () => {
    document.body.classList.add("digitando");
    if (matchMedia("(max-width: 640px)").matches) setTimeout(() => input.scrollIntoView({ block: "start", behavior: "smooth" }), 250);
  });
  input.addEventListener("input", () => {
    estado[chave] = { texto: input.value.trim(), coord: null };
    campo.classList.remove("valido", "erro");
    estado.rota = null; desenharMapa();
    clearTimeout(timer);
    const q = input.value.trim();
    if (q.length < 3) { fechar(); return; }
    timer = setTimeout(async () => {
      const meu = ++pedido;
      lista.innerHTML = '<div class="vazio">Procurando…</div>'; lista.classList.add("on");
      try { const r = await procurarEndereco(q); if (meu === pedido) { resultados = r; marcado = -1; mostrar(); } }
      catch { if (meu === pedido) fechar(); }
    }, 350);
  });
  input.addEventListener("keydown", e => {
    if (!lista.classList.contains("on") || !resultados.length) return;
    if (e.key === "ArrowDown") { e.preventDefault(); marcado = (marcado + 1) % resultados.length; mostrar(); }
    else if (e.key === "ArrowUp") { e.preventDefault(); marcado = (marcado - 1 + resultados.length) % resultados.length; mostrar(); }
    else if (e.key === "Enter" && marcado >= 0) { e.preventDefault(); escolher(resultados[marcado]); }
    else if (e.key === "Escape") fechar();
  });
  lista.addEventListener("mousedown", e => e.preventDefault());
  lista.addEventListener("click", e => { const b = e.target.closest("button[data-i]"); if (b) escolher(resultados[+b.dataset.i]); });
  input.addEventListener("blur", () => setTimeout(() => {
    fechar();
    if (!["origem", "destino"].includes(document.activeElement?.id)) document.body.classList.remove("digitando");
  }, 180));
}

/* Número e complemento */
const numeroDe = chave => $("#num-" + chave).value.trim();
const aptoDe = chave => $("#apto-" + chave).value.trim();
function numeroValido(v) { return /^\d{1,6}[a-zA-Z]?$/.test(v) || /^s\/?n$/i.test(v.replace(/\s|º|°|\./g, "")) || /^sem n/i.test(v); }
/** Endereço completo para o resumo e a mensagem: rua, número (apto) — bairro. */
function enderecoCompleto(chave) {
  const e = estado[chave], p = e.props || {}, num = numeroDe(chave), apto = aptoDe(chave);
  const nTxt = /^s\/?n$/i.test(num.replace(/\s|\./g, "")) ? "s/nº" : num;
  const comp = apto ? `, ${apto}` : "";
  if (p.street) {
    const bairro = [p.district || p.locality, p.city].filter((v, i, a) => v && a.indexOf(v) === i).join(", ");
    return `${p.street}, ${nTxt}${comp}${bairro ? " — " + bairro : ""}`;
  }
  // Só bairro/lugar: número e complemento entre parênteses
  return `${$("#" + chave).value.trim()} (${nTxt === "s/nº" ? "s/nº" : "nº " + nTxt}${comp})`;
}
/** Se a pessoa escolheu só a rua, tenta achar o ponto exato com o número (melhora a distância). */
async function refinarPeloNumero(chave) {
  const e = estado[chave], p = e.props || {}, num = numeroDe(chave);
  if (!p.street || p.housenumber || !/^\d+$/.test(num) || e.refinadoCom === num) return false;
  e.refinadoCom = num;
  try {
    const lista = await procurarEndereco(`${p.street} ${num}, ${p.district || p.city || "Rio de Janeiro"}`, 3);
    const achou = lista.find(r => r.props.street === p.street && String(r.props.housenumber) === num);
    if (achou) { e.coord = achou.coord; return true; }
  } catch {}
  return false;
}

let pedidoRota = 0;
async function enderecoMudou() {
  estado.rota = null; estado.codigo = null;
  desenharMapa();
  if (estado.origem.coord && estado.destino.coord) { try { await garantirRota(); } catch {} }
}
async function garantirRota() {
  if (estado.rota) return estado.rota;
  const meu = ++pedidoRota;
  const r = await calcularRota(estado.origem.coord, estado.destino.coord);
  if (meu === pedidoRota) { estado.rota = r; desenharMapa(); }
  return estado.rota;
}
async function localizarSeFaltar(chave) {
  if (estado[chave].coord) return true;
  const txt = $("#" + chave).value.trim(), campo = $("#c-" + chave);
  if (!txt) { campo.classList.add("erro"); return false; }
  try {
    const r = (await procurarEndereco(txt, 1))[0];
    if (!r) { campo.classList.add("erro"); return false; }
    estado[chave] = { texto: txt, coord: r.coord, props: r.props || {} };
    campo.classList.add("valido"); return true;
  } catch { campo.classList.add("erro"); return false; }
}

/* ====================================================================
   SELEÇÃO DE ITENS
   Cada linha do catálogo tem uma entrada "padrão" (tamanho comum).
   Tamanhos diferentes e medidas informadas viram entradas próprias.
   A seleção é uma só para as abas Civil e Industrial.
   Cada entrada guarda a origem dos dados (confiabilidade):
     conf "informado" (cliente digitou o peso), "padrao" (peso de fábrica)
     ou "estimativa" (calculado pelo tipo e pelo tamanho).
   ==================================================================== */
const uidPadrao = tipo => `${tipo}|0`;
const pedeDados = m => !!(m.dados_insuficientes || m.pede_confirmacao); // o "+" abre o painel para perguntar
function dimsPadrao(m) {
  const t = m.tamanhos?.[0];
  return t ? { comprimento: t.comprimento, largura: t.largura, altura: t.altura, peso: t.peso, rotulo: t.rotulo }
           : { comprimento: m.comprimento, largura: m.largura, altura: m.altura, peso: m.estimativa ? undefined : m.peso, rotulo: "" };
}
/** Peso com faixa e origem. Mesma regra do motor (carga.js → criarItens). */
function estimativaDe(m, d) {
  if (d.pesoInformado) return { peso: d.peso, min: d.peso, max: d.peso, inc: 0, conf: "informado" };
  if (m.peso_padrao) return { peso: m.peso, min: m.peso, max: m.peso, inc: 0, conf: "padrao" };
  const e = Carga.estimarPeso(m, { comprimento: d.comprimento, largura: d.largura, altura: d.altura, peso: d.peso ?? undefined });
  return { peso: e.peso, min: e.min, max: e.max, inc: e.incerteza, conf: "estimativa" };
}
function criarEntrada(uid, tipo, d) {
  const m = MODELOS.get(tipo), e = estimativaDe(m, d);
  return { uid, tipo, rotulo: d.rotulo || "", comprimento: d.comprimento, largura: d.largura, altura: d.altura,
    peso: e.peso, pesoMin: e.min, pesoMax: e.max, conf: e.conf,
    medidasInformadas: !!d.medidasInformadas, pesoInformado: !!d.pesoInformado, confirmado: !!d.confirmado, qtd: 0 };
}
const paraMotor = e => ({ tipo: e.tipo, qtd: e.qtd, uid: e.uid, rotulo: e.rotulo, comprimento: e.comprimento, largura: e.largura, altura: e.altura,
  peso: e.peso, pesoMin: e.pesoMin, pesoMax: e.pesoMax, medidasInformadas: e.medidasInformadas, pesoInformado: e.pesoInformado, confirmado: e.confirmado });

function mudarQtd(uid, delta, tipoSeNovo) {
  let e = estado.selecao.get(uid);
  if (!e) {
    if (delta <= 0) return;
    const m = MODELOS.get(tipoSeNovo);
    if (pedeDados(m)) { abrirFolha(tipoSeNovo); return; } // precisa de resposta antes de entrar na carga
    e = criarEntrada(uid, tipoSeNovo, dimsPadrao(m));
    estado.selecao.set(uid, e);
  }
  e.qtd = Math.max(0, Math.min(40, e.qtd + delta));
  estado.ultimaAcao = `${nomeEntrada(e)}: ${e.qtd} ${e.qtd === 1 ? "unidade" : "unidades"}.`;
  if (!e.qtd) estado.selecao.delete(uid);
  recalcular();
}
const entradas = () => [...estado.selecao.values()].filter(e => e.qtd > 0);
const totalUnidades = () => entradas().reduce((t, e) => t + e.qtd, 0);
const temOutro = () => entradas().some(e => e.tipo.startsWith("outro_"));
function nomeEntrada(e) {
  const m = MODELOS.get(e.tipo);
  return e.rotulo ? `${m.nome} (${e.rotulo})` : m.nome;
}

/* Avaliação de cada item do catálogo no tamanho padrão */
const AVAL_PADRAO = new Map();
function avaliacaoPadrao(tipo) {
  if (!AVAL_PADRAO.has(tipo)) {
    const m = MODELOS.get(tipo);
    AVAL_PADRAO.set(tipo, avaliarEntrada({ ...criarEntrada(uidPadrao(tipo), tipo, dimsPadrao(m)), qtd: 1 }));
  }
  return AVAL_PADRAO.get(tipo);
}
function avaliarEntrada(e) {
  return Carga.avaliarItem(Carga.criarItens([{ ...paraMotor(e), qtd: 1 }])[0], VEICULO);
}

/* Texto de peso conforme a origem do dado (nunca passa precisão que não existe) */
function arredPeso(v) { return v >= 50 ? Math.round(v / 5) * 5 : v >= 10 ? Math.round(v) : Math.round(v * 10) / 10; }
function textoPeso(peso, conf, min, max) {
  if (conf === "informado") return `${kg(peso)} (informado)`;
  if (conf === "padrao") return `${kg(peso)} (de fábrica)`;
  return `≈\u00a0${kg(arredPeso(peso))}`;
}
function textoPesoTotal(p) {
  if (p.pesoConfirmado) return kg(p.pesoTotal);
  return `≈ ${kg(arredPeso(p.pesoTotal))}`;
}

/* Recalcula o plano de carga (agrupado num quadro de animação) */
let agendado = false;
function recalcular() {
  if (agendado) return;
  agendado = true;
  requestAnimationFrame(() => {
    agendado = false;
    estado.codigo = null;
    const lista = entradas();
    estado.plano = lista.length ? Carga.planejarViagens(Carga.criarItens(lista.map(paraMotor)), VEICULO) : null;
    if (estado.plano && estado.viagemVista >= estado.plano.totalViagens) estado.viagemVista = 0;
    renderLista(); renderSuaCarga(); renderSimulador("#simPasso2", true); atualizarResumoNav();
    $("#c-outro").style.display = temOutro() ? "block" : "none";
    anunciar();
    salvarRascunho();
  });
}
/* Leitor de tela: um resumo curto a cada mudança */
function anunciar() {
  const p = estado.plano;
  const resumo = p ? `${totalUnidades()} itens, ${textoPesoTotal(p)}, ${p.totalViagens} ${p.totalViagens === 1 ? "viagem" : "viagens"}. ${NIVEL_TXT[p.nivel]}.` : "Nenhum item escolhido.";
  $("#anuncio").textContent = (estado.ultimaAcao ? estado.ultimaAcao + " " : "") + resumo;
  estado.ultimaAcao = "";
}

/* ---------- Lista do catálogo ---------- */
const semAcentoMin = s => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
function linhaHTML(m, e, ehPadrao, comCategoria) {
  const d = ehPadrao ? dimsPadrao(m) : e;
  const qtd = e ? e.qtd : 0;
  const est = ehPadrao ? estimativaDe(m, d) : { peso: e.peso, min: e.pesoMin, max: e.pesoMax, conf: e.conf };
  const av = ehPadrao ? avaliacaoPadrao(m.tipo) : avaliarEntrada(e);
  const uid = ehPadrao ? uidPadrao(m.tipo) : e.uid;
  const pesoTxt = m.dados_insuficientes && ehPadrao ? "medidas e peso a informar" : textoPeso(est.peso, est.conf);
  const partes = ehPadrao ? [comCategoria ? `${m.aba === "civil" ? "Civil" : "Industrial"} · ${m.categoria}` : "", m.dica, d.rotulo, pesoTxt]
                          : [pesoTxt + (est.conf === "estimativa" && est.min !== est.max ? ` (${kg(arredPeso(est.min))} a ${kg(arredPeso(est.max))})` : ""), e.confirmado ? "conteúdo confirmado" : ""];
  const temOpcoes = m.personalizavel || (m.tamanhos && m.tamanhos.length > 1) || m.pede_confirmacao;
  const textoLink = m.dados_insuficientes ? "Informar medidas" : m.pede_confirmacao ? "Responder" : m.personalizavel ? "Outro tamanho ou medidas" : "Outro tamanho";
  const titulo = av.motivos[0] || av.ressalvas.map(r => r.texto).join(" ");
  return `<div class="linha${qtd ? " tem" : ""}${ehPadrao ? "" : " sub"}" data-uid="${esc(uid)}" data-tipo="${m.tipo}">
    <span class="ico">${Simulador.icone(m.icone)}</span>
    <div class="nome"><b>${esc(ehPadrao ? m.nome : (e.rotulo || "Medida informada"))}</b>
      <small>${esc(partes.filter(Boolean).join(" · "))}</small>
      <div class="meta"><span class="selo ${av.nivel}" title="${esc(titulo)}">${NIVEL_SIMB[av.nivel]} ${NIVEL_TXT[av.nivel]}</span>${ehPadrao && temOpcoes ? `<button type="button" class="link-medidas" data-medidas="${m.tipo}">${textoLink}</button>` : ""}</div>
    </div>
    <div class="qtd">
      <button type="button" data-d="-1" aria-label="Tirar um: ${esc(m.nome)}" ${qtd ? "" : "disabled"}>−</button>
      <span aria-label="Quantidade">${qtd}</span>
      <button type="button" data-d="1" aria-label="Pôr um: ${esc(m.nome)}">+</button>
    </div></div>`;
}
function modelosVisiveis() {
  if (estado.busca) {
    const q = semAcentoMin(estado.busca).split(/\s+/).filter(Boolean);
    return Carga.CATALOGO.filter(m => { const alvo = semAcentoMin(`${m.nome} ${m.dica || ""} ${m.categoria}`); return q.every(t => alvo.includes(t)); });
  }
  let ms = Carga.CATALOGO.filter(m => m.aba === estado.aba);
  if (estado.aba === "industrial" && estado.filtro !== "todos") ms = ms.filter(m => m.categoria === estado.filtro);
  return ms;
}
function renderLista() {
  const ativo = document.activeElement, foco = ativo?.closest?.(".linha") ? { uid: ativo.closest(".linha").dataset.uid, d: ativo.dataset.d } : null;
  const modelos = modelosVisiveis();
  let html = "", cat = "";
  if (estado.busca && !modelos.length) {
    html = `<div class="vazio-busca">Nada encontrado para “${esc(estado.busca)}”. Use um item genérico e informe as medidas:
      <div class="acoes"><button type="button" class="btn-texto" data-medidas="outro_m">Outro item da casa</button><button type="button" class="btn-texto" data-medidas="peca_custom">Outra peça industrial</button><button type="button" class="btn-texto" data-medidas="maquina_custom">Outra máquina</button></div></div>`;
  }
  for (const m of modelos) {
    const titulo = estado.busca ? `${m.aba === "civil" ? "Civil" : "Industrial"} · ${m.categoria}` : m.categoria;
    if (titulo !== cat) { cat = titulo; html += `<h3 class="grupo">${esc(cat)}</h3>`; }
    html += linhaHTML(m, estado.selecao.get(uidPadrao(m.tipo)), true, false);
    for (const e of entradas().filter(x => x.tipo === m.tipo && x.uid !== uidPadrao(m.tipo))) html += linhaHTML(m, e, false);
  }
  $("#listaItens").innerHTML = html;
  $("#abas").classList.toggle("apagado", !!estado.busca);
  $("#listaItens").setAttribute("aria-label", estado.busca ? `Resultados da busca: ${modelos.length}` : "");
  if (foco) {
    const l = $(`.linha[data-uid="${CSS.escape(foco.uid)}"]`);
    const b = l && foco.d ? $(`button[data-d="${foco.d}"]`, l) : null;
    if (b && !b.disabled) b.focus({ preventScroll: true });
    else if (l) $("button[data-d='1']", l)?.focus({ preventScroll: true });
  }
  const cont = { civil: 0, industrial: 0 };
  entradas().forEach(e => { cont[MODELOS.get(e.tipo).aba] += e.qtd; });
  $("#contCivil").textContent = cont.civil || "";
  $("#contIndustrial").textContent = cont.industrial || "";
}
function renderFiltros() {
  const box = $("#filtros");
  box.hidden = estado.aba !== "industrial" || !!estado.busca;
  if (box.hidden) return;
  const cats = [...new Set(Carga.CATALOGO.filter(m => m.aba === "industrial").map(m => m.categoria))];
  box.innerHTML = ["todos", ...cats].map(c => `<button type="button" class="filtro" data-filtro="${esc(c)}" aria-pressed="${estado.filtro === c}">${c === "todos" ? "Todos" : esc(c)}</button>`).join("");
}
function nivelPorGrupo() {
  const mapa = new Map(), p = estado.plano;
  if (!p) return mapa;
  p.viagens.forEach(v => v.alocados.forEach(a => { if (a.ressalvas.length && !mapa.has(a.grupo)) mapa.set(a.grupo, "aten"); }));
  p.aguardandoAvaliacao.forEach(n => mapa.set(n.grupo, "aval"));
  p.naoCabem.forEach(n => mapa.set(n.grupo, "nao"));
  return mapa;
}
function renderSuaCarga() {
  const lista = entradas(), box = $("#suaCarga");
  if (!lista.length) { box.innerHTML = ""; return; }
  const nivel = nivelPorGrupo();
  const extra = { aten: " (cuidados)", aval: " (a avaliar)", nao: " (não cabe)" };
  box.innerHTML = `<span class="rotulo">Sua carga · ${totalUnidades()} ${totalUnidades() === 1 ? "item" : "itens"}</span><div class="chips">${lista.map(e => {
    const n = nivel.get(e.uid) || "";
    return `<span class="chip ${n}"><button type="button" class="ir" data-ir-aba="${MODELOS.get(e.tipo).aba}"><b>${e.qtd}×</b> ${esc(nomeEntrada(e))}<span class="sr">${extra[n] || ""}</span></button><button type="button" data-rm="${esc(e.uid)}" aria-label="Remover ${esc(nomeEntrada(e))}">×</button></span>`;
  }).join("")}</div>`;
}

/* ---------- Simulador (vista aérea da Saveiro) ---------- */
function numerosDosGrupos() {
  const mapa = new Map(); let n = 1;
  for (const e of entradas()) mapa.set(e.uid, n++);
  return mapa;
}
function modoZoom(viagem) {
  if (estado.zoom) return estado.zoom;
  const celular = matchMedia("(max-width: 600px)").matches;
  return celular && !(viagem && viagem.alocados.some(a => a.sobreCabine)) ? "cacamba" : "inteira";
}
function renderSimulador(sel, animar) {
  const box = $(sel); if (!box) return;
  const p = estado.plano, viagens = p ? p.viagens : [];
  const idx = Math.min(estado.viagemVista, Math.max(0, viagens.length - 1));
  const viagem = viagens[idx] || null;
  const numeros = numerosDosGrupos();
  let novos = new Set();
  if (animar && viagem) {
    viagem.alocados.forEach(a => { if (!estado.idsVistos.has(a.id)) novos.add(a.id); });
    estado.idsVistos = new Set(viagens.flatMap(v => v.alocados.map(a => a.id)));
  }
  const nivel = !p ? "vazio" : p.nivel;
  const statusTxt = { vazio: "Caçamba vazia", compativel: "Tudo cabe", ressalva: "Cabe, com cuidados", avaliacao: "Tem item a avaliar", incompativel: "Tem item que não cabe" }[nivel];
  const unidades = totalUnidades(), fora = p ? p.naoCabem.length : 0, aval = p ? p.aguardandoAvaliacao.length : 0;
  const cap = VEICULO.capacidadeKg;
  const pctPeso = viagem ? viagem.pesoMax / cap : 0;     // barra pelo pior caso da estimativa
  const espaco = viagem ? viagem.taxaVolumeComprometido : 0;
  const corBar = f => f > 0.9 ? "alto" : f > 0.7 ? "aten" : "";
  const pesoV = viagem ? (viagem.pesoMin === viagem.pesoMax ? kg(viagem.pesoTotal) : `≈ ${kg(arredPeso(viagem.pesoTotal))}`) : "0 kg";
  const volV = viagem ? viagem.volumeItens : 0;
  const preco = sel === "#simPasso2" ? calcularPreco() : null;
  const modo = modoZoom(viagem);

  let html = `<div class="sim">
    <div class="sim-cab"><h3>Sua Saveiro</h3><span class="status ${nivel}">${nivel === "vazio" ? "" : NIVEL_SIMB[nivel] + " "}${statusTxt}</span></div>`;
  if (preco) html += `<div class="preco-vivo"><span>Preço estimado agora${aval ? ", sem os itens a avaliar" : ""}</span><b>${aval ? "a partir de " : ""}${reais(preco.total)}</b></div>`;
  html += `<dl class="sim-numeros">
      <div><dt>Itens</dt><dd>${unidades}${fora || aval ? `<small>${[aval ? `${aval} a avaliar` : "", fora ? `${fora} não cabe${fora > 1 ? "m" : ""}` : ""].filter(Boolean).join(" · ")}</small>` : ""}</dd></div>
      <div><dt>Peso${viagens.length > 1 ? " (viagem)" : ""}</dt><dd>${pesoV}<small>${viagem && viagem.pesoMin !== viagem.pesoMax ? `até ${kg(arredPeso(viagem.pesoMax))} de ${cap}` : `de ${cap} kg`}</small></dd><div class="barra" aria-hidden="true"><i class="${corBar(pctPeso)}" style="width:${Math.min(100, pctPeso * 100)}%"></i></div></div>
      <div><dt>Espaço usado</dt><dd>${Math.round(espaco * 100)}%<small>≈ ${num(volV, 2)} m³ de itens</small></dd><div class="barra" aria-hidden="true"><i class="${corBar(espaco)}" style="width:${Math.min(100, espaco * 100)}%"></i></div></div>
      <div><dt>Viagens</dt><dd>${viagens.length || "—"}</dd></div>
    </dl>
    <div class="sim-controles">`;
  html += viagens.length > 1 ? `<div class="seg" role="tablist" aria-label="Viagens">${viagens.map((v, i) => `<button type="button" role="tab" data-viagem="${i}" aria-selected="${i === idx}">${i + 1}ª viagem</button>`).join("")}</div>` : "<span></span>";
  html += `<div class="seg" role="group" aria-label="Aproximação do desenho"><button type="button" data-zoom="inteira" aria-pressed="${modo === "inteira"}">Saveiro inteira</button><button type="button" data-zoom="cacamba" aria-pressed="${modo === "cacamba"}">Caçamba de perto</button></div></div>`;
  html += `<div class="sim-tela">${Simulador.desenharSaveiro(VEICULO, viagem, { numeros, novos, modo })}${!viagem ? '<span class="sim-vazio">Os itens aparecem aqui</span>' : ""}</div>`;

  if (viagem) {
    const grupos = new Map();
    viagem.alocados.forEach(a => {
      if (!grupos.has(a.grupo)) grupos.set(a.grupo, { nome: a.nome, qtd: 0, flags: new Set(), aten: false, rack: false });
      const g = grupos.get(a.grupo); g.qtd++;
      if (a.sobreCabine) { g.rack = true; g.flags.add("por cima da cabine, tampa fechada"); if (a.passaDaTraseira > 0.005) g.flags.add(`passa ${num(a.passaDaTraseira, 2)} m da traseira`); return; }
      if (a.passaDaTampa > 0.005) { g.flags.add(`passa ${num(a.passaDaTampa, 2)} m da tampa`); g.aten = true; }
      if (a.zona === "apoiado na borda") { g.flags.add("por cima da caçamba"); g.aten = true; }
      if (a.zona === "acima da altura normal") { g.flags.add("mais alto que o normal"); g.aten = true; }
      if (a.posicao.z > 0.001 && a.zona !== "apoiado na borda") g.flags.add("em cima de outro item");
    });
    html += `<ul class="legenda">${[...grupos.entries()].map(([gid, g]) => `<li><span class="n ${g.rack ? "rack" : g.aten ? "aten" : ""}" aria-hidden="true">${numeros.get(gid) || "•"}</span><span>${g.qtd}× ${esc(g.nome)}${g.flags.size ? ` <span class="obs">— ${[...g.flags].join(", ")}</span>` : ""}</span></li>`).join("")}</ul>`;
    const dist = viagem.distribuicao;
    html += `<div class="sim-rodape"><span class="${dist.ok ? "" : "ruim"}">${dist.ok ? "✓" : "!"} ${esc(dist.texto)}</span><span>≈ estimativa · ✓ confirmado</span></div>`;
  }
  if (p && p.ressalvas.length) {
    const lista = p.ressalvas.map(r => `<li>${esc(r.texto)} <span class="obs">(${esc(r.itens.slice(0, 3).join(", "))}${r.itens.length > 3 ? "…" : ""})</span></li>`);
    // Aberto no computador; no celular começa fechado para não empurrar a lista de itens
    const aberto = estado.cuidadosAbertos ?? matchMedia("(min-width: 1000px)").matches;
    html += `<details class="aviso atencao cuidados" ${aberto ? "open" : ""}><summary><b>! Cuidados no transporte (${lista.length})</b></summary><ul>${lista.join("")}</ul></details>`;
  }
  if (p && p.aguardandoAvaliacao.length) {
    const g = agruparPorGrupo(p.aguardandoAvaliacao);
    html += `<div class="aviso aval"><b>? Precisa de avaliação</b> — fica fora da Saveiro desenhada e do preço automático até ter a informação.<ul>${g.map(n => `<li><b>${n.qtd > 1 ? n.qtd + "× " : ""}${esc(n.nome)}</b>: ${esc(n.motivo)}. <button type="button" class="btn-texto" data-medidas="${n.tipo}" data-substituir="${esc(n.grupo)}">${MODELOS.get(n.tipo).pede_confirmacao ? "Responder" : "Informar"}</button></li>`).join("")}</ul></div>`;
  }
  if (p && p.naoCabem.length) {
    html += `<div class="aviso erro"><b>✕ Não cabe na Saveiro</b><ul>${agruparPorGrupo(p.naoCabem).map(n => `<li><b>${n.qtd > 1 ? n.qtd + "× " : ""}${esc(n.nome)}</b>: ${esc(n.motivo)}. ${esc(n.dica)}</li>`).join("")}</ul></div>`;
  }
  html += `</div>`;
  box.innerHTML = html;
}
function agruparPorGrupo(lista) {
  const m = new Map();
  lista.forEach(n => { if (!m.has(n.grupo)) m.set(n.grupo, { ...n, qtd: 0 }); m.get(n.grupo).qtd++; });
  return [...m.values()];
}
function atualizarResumoNav() {
  const p = estado.plano, preco = calcularPreco();
  $("#resumoNavTxt").textContent = p ? `${NIVEL_SIMB[p.nivel]} ${totalUnidades()} ${totalUnidades() === 1 ? "item" : "itens"} · ${textoPesoTotal(p)} · ${p.totalViagens} ${p.totalViagens === 1 ? "viagem" : "viagens"}` : "Nenhum item escolhido";
  $("#resumoNavPreco").textContent = preco ? (p.aguardandoAvaliacao.length ? "a partir de " : "") + reais(preco.total) : "";
}

/* ---------- Painel de tamanho e medidas ---------- */
const folha = { tipo: null, qtd: 1, substituir: null, voltarPara: null };
function lerMedida(txt) {
  if (!txt) return NaN;
  let t = String(txt).trim().toLowerCase().replace(/\s/g, "").replace(",", ".");
  let fator = 1;
  if (t.endsWith("mm")) { fator = 0.001; t = t.slice(0, -2); }
  else if (t.endsWith("cm")) { fator = 0.01; t = t.slice(0, -2); }
  else if (t.endsWith("m")) t = t.slice(0, -1);
  const n = Number(t);
  return isFinite(n) && t !== "" ? n * fator : NaN;
}
function lerPeso(txt) {
  const t = String(txt || "").trim().toLowerCase().replace(/\s/g, "").replace(/kg$/, "").replace(",", ".");
  if (!t) return null;
  const n = Number(t);
  return isFinite(n) && n > 0 && n <= 5000 ? n : NaN;
}
const fmtM = v => v < 0.1 ? `${num(v * 1000, 1)} mm` : `${num(v, 2)} m`;
function rotuloMedidas(m, c, l, a) {
  if (m.medidas === "tubo") return `Ø ${fmtM(l)} × ${fmtM(c)}`;
  if (m.medidas === "chapa") return `${fmtM(c)} × ${fmtM(l)} · ${fmtM(a)}`;
  return `${fmtM(c)} × ${fmtM(l)} × ${fmtM(a)}`;
}
function abrirFolha(tipo, substituir) {
  const m = MODELOS.get(tipo);
  Object.assign(folha, { tipo, qtd: 1, substituir: substituir || null, voltarPara: document.activeElement });
  $("#folhaIco").innerHTML = Simulador.icone(m.icone);
  $("#folhaTitulo").textContent = m.nome;
  $("#folhaSub").textContent = `${m.aba === "civil" ? "Civil" : "Industrial"} · ${m.categoria}`;
  let html = "";
  if (!m.dados_insuficientes) {
    const tams = m.tamanhos || [{ rotulo: `Tamanho comum${m.dica ? " (" + m.dica + ")" : ""}`, comprimento: m.comprimento, largura: m.largura, altura: m.altura, peso: m.estimativa ? undefined : m.peso }];
    html = tams.map((t, i) => {
      const e = estimativaDe(m, t);
      return `<label class="opcao"><input type="radio" name="tam" value="${i}" ${i === 0 ? "checked" : ""}><span>${esc(t.rotulo)}<small>${textoPeso(e.peso, e.conf)}</small></span></label>`;
    }).join("");
  }
  if (m.personalizavel) html += `<label class="opcao"><input type="radio" name="tam" value="medidas" ${m.dados_insuficientes ? "checked" : ""}><span>Informar as medidas<small>em metros (pode escrever 3mm ou 20cm)</small></span></label>`;
  $("#folhaTamanhos").innerHTML = html;
  $("#t-tam").hidden = !html;
  const rot = Carga.ROTULOS_MEDIDAS[m.medidas] || Carga.ROTULOS_MEDIDAS.caixa;
  const ajudas = { "Comprimento": "ex.: 2,5", "Diâmetro": "ex.: 0,10 (= 100 mm)", "Espessura": "ex.: 0,003 (= 3 mm)", "Largura": "ex.: 1,0", "Altura": "ex.: 0,8" };
  const valores = m.dados_insuficientes ? ["", "", ""] : [m.comprimento, m.largura, m.altura].map(v => num(v, 4));
  $("#folhaCampos").className = "medidas" + (rot.length === 2 ? " duas" : "");
  $("#folhaCampos").innerHTML = rot.map((r, i) => `<div><label for="med${i}">${esc(r)} (m)</label><input type="text" inputmode="decimal" id="med${i}" value="${valores[i]}" autocomplete="off" aria-describedby="medaj${i}"><small id="medaj${i}">${esc(ajudas[r.split(" ")[0]] || "")}</small></div>`).join("");
  $("#folhaPeso").value = "";
  $("#folhaConfirmaBox").hidden = !m.pede_confirmacao;
  $("#folhaConfirma").checked = false;
  $("#folhaConfirmaTxt").textContent = m.pede_confirmacao ? `Confirmo: ${m.pede_confirmacao}.` : "";
  $("#folhaQtd").textContent = "1";
  $("#folhaFundo").hidden = false; $("#folha").hidden = false;
  document.body.style.overflow = "hidden";
  atualizarFolha();
  setTimeout(() => ($("#folha input[name=tam]:checked") || $("#med0") || $("#folhaPeso")).focus(), 30);
}
function fecharFolha() {
  $("#folha").hidden = true; $("#folhaFundo").hidden = true;
  document.body.style.overflow = "";
  if (folha.voltarPara && document.contains(folha.voltarPara)) folha.voltarPara.focus({ preventScroll: true });
}
/** Lê o que está escolhido no painel e devolve as medidas, o peso e as confirmações. */
function leituraFolha() {
  const m = MODELOS.get(folha.tipo);
  const op = $("#folha input[name=tam]:checked")?.value || (m.dados_insuficientes ? "medidas" : "0");
  let d, uid;
  if (op !== "medidas") {
    const t = (m.tamanhos || [])[+op] || { rotulo: "", comprimento: m.comprimento, largura: m.largura, altura: m.altura, peso: m.estimativa ? undefined : m.peso };
    d = { ...t, rotulo: m.tamanhos ? t.rotulo : "" };
    uid = `${m.tipo}|${op}`;
  } else {
    const v = $$("#folhaCampos input").map(i => lerMedida(i.value));
    if (m.medidas === "tubo") v[2] = v[1];
    if (v.some(x => !(x > 0) || x > 15)) return { ok: false, msg: "Confira as medidas: use números em metros, maiores que zero (ex.: 2,5)." };
    const [c, l, a] = v;
    d = { comprimento: c, largura: l, altura: a, rotulo: rotuloMedidas(m, c, l, a), medidasInformadas: true };
    uid = `${m.tipo}|m:${[c, l, a].map(x => x.toFixed(4)).join("x")}`;
  }
  const peso = lerPeso($("#folhaPeso").value);
  if (Number.isNaN(peso)) return { ok: false, msg: "O peso precisa ser um número em kg (ex.: 120)." };
  if (peso) { d.peso = peso; d.pesoInformado = true; uid += `|p${peso}`; }
  else if (op === "medidas") d.peso = undefined;
  if (m.pede_confirmacao && $("#folhaConfirma").checked) { d.confirmado = true; uid += "|c"; }
  return { ok: true, uid, d };
}
function atualizarFolha() {
  const m = MODELOS.get(folha.tipo);
  $("#folhaMedidas").hidden = ($("#folha input[name=tam]:checked")?.value || (m.dados_insuficientes ? "medidas" : "")) !== "medidas";
  const r = leituraFolha(), box = $("#folhaEstimativa"), add = $("#folhaAdd");
  if (!r.ok) { box.innerHTML = `<div class="aviso erro" style="margin:0">${esc(r.msg)}</div>`; add.disabled = true; return; }
  add.disabled = false;
  const ent = { ...criarEntrada(r.uid, m.tipo, r.d), qtd: 1 };
  const vol = ent.comprimento * ent.largura * ent.altura;
  const volTxt = vol < 1 ? `${num(vol * 1000, vol * 1000 < 10 ? 1 : 0)} litros` : `${num(vol, 2)} m³`;
  const av = avaliarEntrada(ent);
  const confMed = r.d.medidasInformadas ? '<span class="conf ok">✓ informadas por você</span>' : '<span class="conf">≈ tamanho médio</span>';
  const confPeso = { informado: '<span class="conf ok">✓ informado por você</span>', padrao: '<span class="conf ok">✓ peso de fábrica</span>', estimativa: '<span class="conf">≈ estimativa</span>' }[ent.conf];
  const metodo = m.estimativa?.metodo === "densidade" ? `pela densidade do ${Carga.MATERIAIS[m.estimativa.material].nome}` : "pelo peso médio desse tipo de objeto";
  let html = `<div class="linha-est"><span>Medidas</span><b>${esc(rotuloMedidas(m, ent.comprimento, ent.largura, ent.altura))}${confMed}</b></div>
    <div class="linha-est"><span>Volume</span><b>${volTxt}</b></div>
    <div class="linha-est"><span>Peso${folha.qtd > 1 ? ` (${folha.qtd} unidades)` : ""}</span><b>${ent.conf === "estimativa" ? "≈ " + kg(arredPeso(ent.peso * folha.qtd)) : kg(ent.peso * folha.qtd)}${confPeso}</b></div>`;
  if (ent.conf === "estimativa" && ent.pesoMin !== ent.pesoMax) html += `<div class="nota">Cada um deve pesar entre ${kg(arredPeso(ent.pesoMin))} e ${kg(arredPeso(ent.pesoMax))}, calculado ${metodo}. ${ent.pesoMax - ent.pesoMin > 40 ? "Se souber o peso, informe acima: a conta fica mais certa." : ""}</div>`;
  if (m.granel) { const n = Carga.criarItens([{ ...paraMotor(ent), qtd: 1 }]).length; html += `<div class="nota">Material solto vai dividido em ${n} ${n === 1 ? "parte" : "partes"}; se passar do peso, vai em mais de uma viagem.</div>`; }
  const cls = { compativel: "ok", ressalva: "atencao", avaliacao: "aval", incompativel: "erro" }[av.nivel];
  const texto = av.nivel === "incompativel" ? `${av.motivos[0]}. ${av.dica}` : av.nivel === "avaliacao" ? `${av.motivos[0]}. ${av.pedido || ""}` : av.nivel === "ressalva" ? av.ressalvas.map(x => x.texto).join(" ") : "Vai normalmente dentro da caçamba.";
  html += `<div class="aviso ${cls}"><b>${NIVEL_SIMB[av.nivel]} ${NIVEL_TXT[av.nivel]}</b> — ${esc(texto)}</div>`;
  box.innerHTML = html;
  add.textContent = av.nivel === "incompativel" ? "Adicionar mesmo assim" : av.nivel === "avaliacao" ? "Adicionar para o Thiago avaliar" : "Adicionar à carga";
}
function confirmarFolha() {
  const r = leituraFolha(); if (!r.ok) return;
  if (folha.substituir) estado.selecao.delete(folha.substituir); // respondeu a uma pendência: troca a entrada
  let e = estado.selecao.get(r.uid);
  if (!e) { e = criarEntrada(r.uid, folha.tipo, r.d); estado.selecao.set(r.uid, e); }
  e.qtd = Math.min(40, e.qtd + folha.qtd);
  estado.ultimaAcao = `${nomeEntrada(e)} adicionado.`;
  fecharFolha(); recalcular();
}
/* Mantém o Tab dentro de uma janela aberta (painel de medidas e fotos) */
function prenderFoco(container, ev) {
  if (ev.key !== "Tab") return;
  const f = $$("button,input,select,textarea,a[href],[tabindex]:not([tabindex='-1'])", container).filter(x => !x.disabled && x.offsetParent !== null);
  if (!f.length) return;
  const primeiro = f[0], ultimo = f[f.length - 1];
  if (ev.shiftKey && document.activeElement === primeiro) { ev.preventDefault(); ultimo.focus(); }
  else if (!ev.shiftKey && document.activeElement === ultimo) { ev.preventDefault(); primeiro.focus(); }
}

/* ====================================================================
   PASSOS
   ==================================================================== */
const textoBotao = ["Próximo", "Próximo", "Ver o preço", ""];
function irPara(n, { foco = true } = {}) {
  $$(".step").forEach((s, i) => s.classList.toggle("on", i === n));
  $$("#etapas li").forEach((li, i) => {
    li.classList.toggle("feito", i < n); li.classList.toggle("atual", i === n);
    if (i === n) li.setAttribute("aria-current", "step"); else li.removeAttribute("aria-current");
    li.querySelector("span").textContent = i < n ? "✓" : String(i + 1);
  });
  $("#erroGeral").style.display = "none";
  estado.passo = n;
  $("#painel").classList.toggle("largo", n === 1);
  $("#painel").classList.toggle("passo2", n === 1);
  document.body.classList.remove("digitando");
  $("#btnVoltar").style.display = n > 0 && n < 3 ? "inline-block" : "none";
  $("#nav").style.display = n === 3 ? "none" : "";
  $("#btnProximo").textContent = textoBotao[n];
  if (n === 0) setTimeout(desenharMapa, 50);
  if (n === 1) { renderFiltros(); recalcular(); }
  if (n === 3) montarResultado();
  if (foco) {
    $("#painel").scrollIntoView({ behavior: "smooth", block: "start" });
    const h = $(".step.on h2"); if (h) setTimeout(() => h.focus({ preventScroll: true }), 50);
  }
}
function erro(msg) {
  const e = $("#erroGeral"); e.textContent = msg; e.style.display = "block";
  e.scrollIntoView({ behavior: "smooth", block: "center" });
}
/* Liga a mensagem de erro de cada campo ao campo (leitores de tela) */
function sincronizarAria() {
  $$(".campo").forEach(c => {
    const i = c.querySelector("input,select,textarea"); if (!i) return;
    if (c.classList.contains("erro")) i.setAttribute("aria-invalid", "true"); else i.removeAttribute("aria-invalid");
  });
}
async function validarPasso(n) {
  $("#erroGeral").style.display = "none";
  try {
    if (n === 0) {
      const btn = $("#btnProximo"); btn.disabled = true; btn.textContent = "Calculando o caminho…";
      try {
        const a = await localizarSeFaltar("origem"), b = await localizarSeFaltar("destino");
        let numerosOk = true;
        for (const k of ["origem", "destino"]) {
          const ok = numeroValido(numeroDe(k));
          $("#c-num-" + k).classList.toggle("erro", !ok);
          if (!ok) numerosOk = false;
        }
        desenharMapa();
        if (!a || !b || !numerosOk) {
          erro(!a || !b ? "Confira os endereços marcados em vermelho." : "Falta o número do endereço (se não tiver número, escreva S/N).");
          sincronizarAria();
          const c = $(".step.on .campo.erro input"); if (c) c.focus();
          return false;
        }
        const mudou = (await refinarPeloNumero("origem")) | (await refinarPeloNumero("destino"));
        if (mudou) { estado.rota = null; estado.codigo = null; }
        await garantirRota();
        return true;
      } catch { erro("Não conseguimos calcular o caminho agora. Espere um pouco e tente de novo."); return false; }
      finally { btn.disabled = false; btn.textContent = textoBotao[0]; }
    }
    if (n === 1) {
      if (!totalUnidades()) { erro("Escolha pelo menos uma coisa para levar."); return false; }
      const p = estado.plano;
      if (!p.totalViagens && !p.aguardandoAvaliacao.length) { erro("Nenhum dos itens escolhidos cabe na Saveiro. Fale com o Thiago pelo WhatsApp."); return false; }
      return true;
    }
    if (n === 2) {
      let ok = true;
      const nome = $("#nome").value.trim();
      $("#c-nome").classList.toggle("erro", !nome); if (!nome) ok = false;
      const tel = $("#tel").value.replace(/\D/g, "");
      const telRuim = tel.length > 0 && tel.length < 10;
      $("#c-tel").classList.toggle("erro", telRuim); if (telRuim) ok = false;
      const d = $("#data").value, dRuim = !!d && d < hoje();
      $("#c-data").classList.toggle("erro", dRuim); if (dRuim) ok = false;
      sincronizarAria();
      if (!ok) { const c = $(".step.on .campo.erro input"); if (c) c.focus(); }
      return ok;
    }
    return true;
  } finally { sincronizarAria(); }
}
const hoje = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const dataBonita = iso => { const [y, m, d] = iso.split("-").map(Number); return new Date(y, m - 1, d).toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" }); };

/* ====================================================================
   RESULTADO
   ==================================================================== */
function nomesAgrupados(lista) {
  const cont = {};
  lista.forEach(a => { cont[a.nome] = (cont[a.nome] || 0) + 1; });
  return Object.entries(cont).map(([nome, n]) => n > 1 ? `${n} × ${minusc1(nome)}` : minusc1(nome)).join(", ");
}
function descricaoItens() {
  const outro = $("#outroDesc").value.trim();
  return entradas().map(e => {
    let nome = minusc1(nomeEntrada(e));
    if (e.tipo.startsWith("outro_") && outro) nome += ` (${outro})`;
    return `${e.qtd} × ${nome}`;
  }).join(", ");
}
function novoCodigo() {
  const letras = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  return "TRC-" + [...crypto.getRandomValues(new Uint8Array(5))].map(n => letras[n % letras.length]).join("");
}
function montarResultado() {
  if (!estado.codigo) estado.codigo = novoCodigo();
  $("#enviado").style.display = "none";
  const p = calcularPreco(), plano = estado.plano, pend = plano.aguardandoAvaliacao.length;
  $("#codigoTxt").textContent = `Número do pedido: ${estado.codigo}`;
  // Valor: completo, parcial (há itens a avaliar) ou só avaliação
  $("#totalRotulo").textContent = !p ? "Precisa de avaliação" : pend ? "Valor parcial" : "Orçamento estimado";
  $("#totalNota").textContent = !p ? "O Thiago passa o valor depois de avaliar." : pend ? `Sem ${pend === 1 ? "o item que precisa" : `os ${pend} itens que precisam`} de avaliação.` : "Pesos e medidas estimados; o Thiago confirma.";
  $("#valorTotal").textContent = p ? reais(p.total) : "—";
  let linhas = "";
  if (p) {
    if (p.viagens > 1) linhas += `<tr><td>Transporte em ${p.viagens} viagens<small>${km1(p.km)} km no total, contando ${km1(p.kmExtra)} km das viagens extras</small></td><td>${reais(p.transporte)}</td></tr>`;
    else if (p.usouMinimo) linhas += `<tr><td>Transporte (valor mínimo)<small>${km1(p.km)} km no total</small></td><td>${reais(p.transporte)}</td></tr>`;
    else linhas += `<tr><td>Transporte<small>${km1(p.km)} km no total, saindo do Engenho da Rainha e voltando</small></td><td>${reais(p.transporte)}</td></tr>`;
    if (p.taxaExtra) linhas += `<tr><td>Taxa das viagens extras</td><td>${reais(p.taxaExtra)}</td></tr>`;
    if (p.itensQtd) linhas += `<tr><td>Itens (${p.itensQtd})<small>${textoPortes(p.portes)}</small></td><td>${reais(p.itensValor)}</td></tr>`;
    linhas += `<tr><td>Peso (${textoPesoTotal(plano)})<small>${p.pesoCobrado > 0 ? `acima dos ${CONFIG.cobrancaPorPeso.franquiaKg} kg já inclusos` : `até ${CONFIG.cobrancaPorPeso.franquiaKg} kg já está incluso`}</small></td><td>${reais(p.pesoValor)}</td></tr>`;
    p.acrescimos.forEach(a => { linhas += `<tr><td>${esc(a.texto)}${a.qtd > 1 ? `<small>${a.qtd} unidades</small>` : ""}</td><td>${reais(a.valor)}</td></tr>`; });
    if (p.ajud) linhas += `<tr><td>${p.nAjud} ajudante${p.nAjud > 1 ? "s" : ""}</td><td>${reais(p.ajud)}</td></tr>`;
    linhas += `<tr><td>Total${pend ? " parcial" : ""}</td><td>${reais(p.total)}</td></tr>`;
  }
  $("#contas").innerHTML = linhas;
  $("#contas").hidden = !p;

  $("#avisoViagens").innerHTML = p && p.viagens > 1
    ? `<div class="aviso atencao">Suas coisas não cabem de uma vez na Saveiro, então serão <b>${p.viagens} viagens</b>:<ul>${plano.viagens.map(v => `<li><b>${v.numero}ª:</b> ${esc(nomesAgrupados(v.alocados))}</li>`).join("")}</ul></div>` : "";
  $("#avisoNaoCabe").innerHTML = plano.naoCabem.length
    ? `<div class="aviso erro"><b>✕ ${esc([...new Set(plano.naoCabem.map(n => n.nome))].join(", "))}</b> não entrou no preço porque não cabe na Saveiro. O Thiago vai ver isso com você no WhatsApp.</div>` : "";
  $("#avisoAvaliacao").innerHTML = pend
    ? `<div class="aviso aval"><b>? Precisa de avaliação:</b><ul>${agruparPorGrupo(plano.aguardandoAvaliacao).map(n => `<li><b>${esc(n.nome)}</b>: ${esc(n.motivo)}.</li>`).join("")}</ul>Mande o pedido assim mesmo: o Thiago avalia e passa o valor final pelo WhatsApp.</div>` : "";
  $("#btnPedido").lastChild.textContent = p ? (pend ? " Mandar pedido e pedir avaliação" : " Mandar pedido no WhatsApp") : " Pedir avaliação no WhatsApp";

  estado.viagemVista = 0;
  renderSimulador("#simResultado", false);
  $("#comoCalculamos").innerHTML = p ? explicacaoPreco(p) : "";

  const linhasResumo = [
    ["Retirada", enderecoCompleto("origem")], ["Entrega", enderecoCompleto("destino")],
    ["O que vai", descricaoItens()],
    ["Ajudante", ajudantes() ? `${ajudantes()} ajudante${ajudantes() > 1 ? "s" : ""}` : "Não"],
    ["Escada", $("#escada").value],
    ["Quando", ($("#data").value ? dataBonita($("#data").value) : "Dia a combinar") + " · " + $("input[name=periodo]:checked").value]
  ];
  $("#resumo").innerHTML = linhasResumo.map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join("");

  // Pix só quando o valor está fechado (sem itens a avaliar)
  const pixLiberado = p && !pend;
  $("#pixBox").hidden = !pixLiberado;
  $("#pixEspera").hidden = pixLiberado;
  if (pixLiberado) {
    const pix = codigoPix(p.total, estado.codigo);
    $("#pixCodigo").textContent = pix;
    $("#pixChave").textContent = cnpj(CONFIG.chavePix);
    if (window.qrcode) { const q = qrcode(0, "M"); q.addData(pix); q.make(); $("#qr").innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true }); $("#qr").style.display = ""; }
    else $("#qr").style.display = "none";
  }
}
function textoPortes(portes) {
  const c = CONFIG.cobrancaPorItem;
  return Object.entries(portes).filter(([, n]) => n).map(([k, n]) => `${n} ${c[k].nome}${n > 1 ? "s" : ""} × ${reais(c[k].valor)}`).join(" + ");
}
/** Seção "Como calculamos o seu preço": a conta passo a passo, com a origem de cada número. */
function explicacaoPreco(p) {
  const c = CONFIG, pk = valorPorKm(), litro = c.precoCombustivel / c.consumoKmPorLitro, plano = estado.plano;
  const kmBase = estado.rota.kmCircuito;
  const passos = [];
  passos.push(`<li><b>Caminho da Saveiro — ${reais(p.transporte)}</b>
    <p>A Saveiro sai da base no Engenho da Rainha, vai até a retirada, leva até a entrega e volta: <b>${km1(kmBase)} km</b> <span class="conf">≈ calculado pelo mapa</span>.${p.viagens > 1 ? ` Como serão ${p.viagens} viagens, somamos mais ${km1(p.kmExtra)} km (voltar da entrega para buscar o resto e levar de novo), total de <b>${km1(p.km)} km</b>.` : ""}</p>
    <p>Cada km custa <b>${reais(pk)}</b> <span class="conf ok">✓ tabela do Thiago</span>: ${reais(c.precoCombustivel)} do litro ÷ ${c.consumoKmPorLitro} km por litro = ${reais(litro)} de combustível por km, × ${c.fatorPadrao} para cobrir desgaste, manutenção e o tempo do motorista.</p>
    <p class="conta">${km1(p.km)} km × ${reais(pk)} = ${reais(p.km * pk)}${p.usouMinimo ? ` → vale o valor mínimo de ${reais(c.valorMinimoFrete)}` : ""}</p></li>`);
  const ci = c.cobrancaPorItem;
  passos.push(`<li><b>Itens — ${reais(p.itensValor)}</b>
    <p>Cada item paga pelo tamanho: pequeno ${reais(ci.pequeno.valor)} (${ci.pequeno.exemplo}), médio ${reais(ci.medio.valor)} (${ci.medio.exemplo}), grande ${reais(ci.grande.valor)} (${ci.grande.exemplo}).${entradas().some(e => MODELOS.get(e.tipo).granel) ? " Material solto (entulho) paga só pelo peso." : ""}</p>
    <p class="conta">${p.itensQtd ? textoPortes(p.portes) + " = " + reais(p.itensValor) : "Nenhum item cobrado por tamanho"}</p></li>`);
  const pesoConf = plano.pesoConfirmado ? '<span class="conf ok">✓ peso confirmado</span>' : `<span class="conf">≈ estimado, entre ${kg(arredPeso(plano.pesoMin))} e ${kg(arredPeso(plano.pesoMax))}</span>`;
  passos.push(`<li><b>Peso — ${reais(p.pesoValor)}</b>
    <p>Os primeiros ${c.cobrancaPorPeso.franquiaKg} kg já estão no preço. Acima disso, ${reais(c.cobrancaPorPeso.valorPorKg)} por kg. Sua carga: ${textoPesoTotal(plano)} ${pesoConf}. A conta usa o valor do meio da estimativa.</p>
    <p class="conta">${p.pesoCobrado > 0 ? `${kg(Math.round(p.pesoKg))} − ${c.cobrancaPorPeso.franquiaKg} kg = ${kg(Math.round(p.pesoCobrado))} × ${reais(c.cobrancaPorPeso.valorPorKg)} = ${reais(p.pesoValor)}` : `Dentro dos ${c.cobrancaPorPeso.franquiaKg} kg inclusos`}</p></li>`);
  if (p.acrescimos.length) passos.push(`<li><b>Cuidados extras — ${reais(p.acrescimos.reduce((t, a) => t + a.valor, 0))}</b><p>${p.acrescimos.map(a => `${esc(a.texto)}: ${a.qtd} × ${reais(a.valor / a.qtd)}`).join("; ")}.</p></li>`);
  if (p.taxaExtra) passos.push(`<li><b>Viagens extras — ${reais(p.taxaExtra)}</b><p>${reais(c.taxaPorViagemExtra)} por viagem a mais.</p></li>`);
  passos.push(`<li><b>Ajudantes — ${reais(p.ajud)}</b><p>${p.nAjud ? `${p.nAjud} × ${reais(c.valorPorAjudante)}.` : "Você não pediu ajudante (o motorista não carrega peso)."}</p></li>`);
  const soma = p.transporte + p.taxaExtra + p.itensValor + p.pesoValor + p.ajud + p.acrescimos.reduce((t, a) => t + a.valor, 0);
  const pend = plano.aguardandoAvaliacao.length, fora = plano.naoCabem.length;
  return `<details open><summary>Como calculamos o seu preço</summary>
    <ul class="legenda-conf"><li>✓ confirmado: tabela de preço, peso de fábrica ou dado informado por você</li><li>≈ estimativa: calculado pelo tipo e pelo tamanho</li><li>? avaliação: falta informação, o Thiago confirma</li></ul>
    <ol class="passos-conta">${passos.join("")}</ol>
    <div class="soma"><span>Soma: ${reais(soma)}, arredondada para cima</span><b>${reais(p.total)}</b></div>
    <p class="nota-conta">${pend ? `? ${pend} ${pend === 1 ? "item ficou" : "itens ficaram"} fora da conta porque ${pend === 1 ? "precisa" : "precisam"} de avaliação. ` : ""}${fora ? `${fora} ${fora === 1 ? "item não cabe" : "itens não cabem"} na Saveiro e não entra${fora === 1 ? "" : "m"} na conta. ` : ""}O Thiago confirma tudo pelo WhatsApp.</p>
  </details>`;
}
const cnpj = c => c.replace(/^(\d{2})(\d{3})(\d{3})(\d{4})(\d{2})$/, "$1.$2.$3/$4-$5");
const telBonito = n => n.replace(/^55(\d{2})(\d{5})(\d{4})$/, "($1) $2-$3");

const RESUMO_RESSALVA = { cabine: "vai por cima da cabine, tampa fechada", traseira: "passa da traseira (sinalização)", tampa: "passa da tampa (tampa aberta + sinalização)", borda: "vai por cima da caçamba, amarrado", altura: "mais alto que o normal, amarrado em pé", pesado: "item pesado (2 pessoas ou mais)", muito_pesado: "precisa de rampa, talha ou munck", granel: "material solto, coberto com lona", perigoso: "confirmar que não tem produto perigoso" };
function mensagemWhatsApp() {
  const p = calcularPreco(), plano = estado.plano, pend = plano.aguardandoAvaliacao;
  const m = [];
  m.push(`*${p ? "Pedido de frete" : "Pedido de avaliação de frete"} ${estado.codigo}*`, "");
  m.push(`*Nome:* ${$("#nome").value.trim()}` + ($("#tel").value ? ` · ${$("#tel").value}` : ""));
  m.push(`*Quando:* ${$("#data").value ? dataBonita($("#data").value) : "a combinar"} · ${$("input[name=periodo]:checked").value}`);
  m.push(`*Retirada:* ${enderecoCompleto("origem")}`);
  m.push(`*Entrega:* ${enderecoCompleto("destino")}`);
  m.push(`*Itens:* ${descricaoItens()}`);
  if (p) m.push(`*Peso:* ${textoPesoTotal(plano)}${plano.pesoConfirmado ? "" : ` (estimado, entre ${kg(arredPeso(plano.pesoMin))} e ${kg(arredPeso(plano.pesoMax))})`}`);
  m.push(`*Ajudante:* ${ajudantes() ? ajudantes() + " (" + reais(ajudantes() * CONFIG.valorPorAjudante) + ")" : "não (cliente carrega)"}`);
  m.push(`*Escada:* ${$("#escada").value}`);
  if ($("#obs").value.trim()) m.push(`*Observação:* ${$("#obs").value.trim()}`);
  m.push("");
  if (p && p.viagens > 1) {
    m.push(`*Viagens:* ${p.viagens}`);
    plano.viagens.forEach(v => m.push(`  ${v.numero}ª: ${nomesAgrupados(v.alocados)}`));
  }
  if (plano.ressalvas.length) {
    m.push(`*Cuidados:*`);
    plano.ressalvas.forEach(r => m.push(`  - ${r.itens.slice(0, 3).map(minusc1).join(", ")}: ${RESUMO_RESSALVA[r.codigo] || r.texto}`));
  }
  if (pend.length) {
    m.push(`*Precisa de avaliação (fora do valor):*`);
    agruparPorGrupo(pend).forEach(n => m.push(`  - ${n.qtd > 1 ? n.qtd + "× " : ""}${n.nome}: ${n.motivo}`));
  }
  if (plano.naoCabem.length) m.push(`*Não cabe na Saveiro:* ${[...new Set(plano.naoCabem.map(n => n.nome))].join(", ")} (fora do valor)`);
  m.push(`*Distância:* ${km1(estado.rota.kmTrecho)} km entre os endereços${p ? ` · ${km1(p.km)} km no total` : ""}`);
  if (p) {
    m.push(`*Conta:* caminho ${reais(p.transporte)} + itens ${reais(p.itensValor)} + peso ${reais(p.pesoValor)}${p.ajud ? ` + ajudante ${reais(p.ajud)}` : ""}${p.acrescimos.length ? ` + cuidados ${reais(p.acrescimos.reduce((t, a) => t + a.valor, 0))}` : ""}`);
    m.push(`*${pend.length ? "Valor parcial" : "Valor total"}:* ${reais(p.total)}`, "");
  } else m.push("");
  m.push("Estou ciente que o motorista não carrega peso e que o pagamento é antecipado (Pix ou cartão).");
  return m.join("\n");
}
const abrirWhatsApp = txt => window.open(`https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent(txt)}`, "_blank", "noopener");

async function copiar(texto, botao, rotulo) {
  let ok = false;
  try { await navigator.clipboard.writeText(texto); ok = true; }
  catch {
    const t = document.createElement("textarea"); t.value = texto; t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); try { ok = document.execCommand("copy"); } catch {} t.remove();
  }
  botao.textContent = ok ? "Copiado!" : "Não deu";
  setTimeout(() => botao.textContent = rotulo, 2500);
}

/* ====================================================================
   GALERIA — visualizador de fotos (teclado, toque e leitor de tela)
   ==================================================================== */
const visor = { i: 0, botoes: [], voltarPara: null };
function abrirFoto(i) {
  visor.voltarPara = document.activeElement;
  $("#visor").hidden = false; document.body.style.overflow = "hidden";
  mostrarFoto(i);
  $("#visorFechar").focus();
}
function mostrarFoto(i) {
  const n = visor.botoes.length;
  visor.i = (i + n) % n;
  const b = visor.botoes[visor.i];
  const img = $("#visorImg");
  img.src = b.dataset.grande; img.alt = $("img", b).alt;
  $("#visorLeg").textContent = b.dataset.legenda;
  $("#visorConta").textContent = `${visor.i + 1} de ${n}`;
  [visor.i + 1, visor.i - 1].forEach(k => { const v = visor.botoes[(k + n) % n]; const pre = new Image(); pre.src = v.dataset.grande; });
}
function fecharFoto() {
  $("#visor").hidden = true; document.body.style.overflow = "";
  if (visor.voltarPara) visor.voltarPara.focus({ preventScroll: true });
}

/* ====================================================================
   RASCUNHO — guarda o orçamento em andamento neste aparelho
   ==================================================================== */
const CHAVE_RASCUNHO = "trc_rascunho_v1";
let timerRascunho;
function salvarRascunho() {
  clearTimeout(timerRascunho);
  timerRascunho = setTimeout(() => {
    try {
      const vazio = !entradas().length && !estado.origem.coord && !estado.destino.coord;
      if (vazio) { localStorage.removeItem(CHAVE_RASCUNHO); return; }
      const campos = {};
      ["origem", "destino", "num-origem", "apto-origem", "num-destino", "apto-destino", "escada", "outroDesc", "data", "obs"].forEach(id => campos[id] = $("#" + id).value);
      localStorage.setItem(CHAVE_RASCUNHO, JSON.stringify({
        t: Date.now(), campos, ajud: ajudantes(), periodo: $("input[name=periodo]:checked").value,
        origem: estado.origem.coord ? estado.origem : null, destino: estado.destino.coord ? estado.destino : null,
        selecao: entradas()
      }));
    } catch {}
  }, 400);
}
function restaurarRascunho() {
  let r;
  try { r = JSON.parse(localStorage.getItem(CHAVE_RASCUNHO) || "null"); } catch { r = null; }
  if (!r || Date.now() - r.t > 3 * 24 * 3600e3) return false;
  Object.entries(r.campos || {}).forEach(([id, v]) => { const el = $("#" + id); if (el && v != null) el.value = v; });
  $(`input[name=ajud][value="${r.ajud || 0}"]`).checked = true;
  const per = $(`input[name=periodo][value="${r.periodo}"]`); if (per) per.checked = true;
  ["origem", "destino"].forEach(k => { if (r[k]) { estado[k] = r[k]; $("#c-" + k).classList.add("valido"); } });
  (r.selecao || []).forEach(e => { if (MODELOS.has(e.tipo)) estado.selecao.set(e.uid, e); });
  $("#avisoRascunho").hidden = false;
  return true;
}
function limparOrcamento() {
  ["origem", "destino"].forEach(k => { $("#" + k).value = ""; $("#num-" + k).value = ""; $("#apto-" + k).value = ""; estado[k] = { texto: "", coord: null }; $("#c-" + k).classList.remove("valido", "erro"); $("#c-num-" + k).classList.remove("erro"); });
  estado.selecao.clear(); estado.rota = null; estado.codigo = null; estado.idsVistos = new Set(); estado.busca = ""; $("#busca").value = ""; $("#outroDesc").value = "";
  try { localStorage.removeItem(CHAVE_RASCUNHO); } catch {}
  $("#avisoRascunho").hidden = true;
  desenharMapa(); recalcular();
}

/* ====================================================================
   INÍCIO
   ==================================================================== */
function salvar(k, v) { try { localStorage.setItem("trc_" + k, v); } catch {} }
function ler(k) { try { return localStorage.getItem("trc_" + k) || ""; } catch { return ""; } }
function mascaraTel(v) {
  const d = v.replace(/\D/g, "").slice(0, 11);
  if (d.length <= 2) return d ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}
function trocarAba(aba, focar) {
  estado.aba = aba;
  $$(".aba").forEach(b => { const sel = b.dataset.aba === aba; b.setAttribute("aria-selected", String(sel)); b.tabIndex = sel ? 0 : -1; if (sel && focar) b.focus(); });
  $("#listaItens").setAttribute("aria-labelledby", aba === "civil" ? "abaCivil" : "abaIndustrial");
  renderFiltros(); renderLista();
}

document.addEventListener("DOMContentLoaded", () => {
  $("#cnpj").textContent = cnpj(CONFIG.chavePix);
  $("#telThiago").textContent = telBonito(CONFIG.whatsapp);
  $("#telTopo").textContent = telBonito(CONFIG.whatsapp);
  const linkWa = `https://wa.me/${CONFIG.whatsapp}?text=${encodeURIComponent("Olá, Thiago! Vim pelo site e queria fazer um frete.")}`;
  $("#linkWhats").href = linkWa; $("#linkWhats2").href = linkWa;
  $("#precoAjud1").textContent = `mais ${reais(CONFIG.valorPorAjudante)}`;
  $("#precoAjud2").textContent = `mais ${reais(2 * CONFIG.valorPorAjudante)}`;
  // Mensagens de erro ligadas aos campos
  $$(".campo").forEach((c, k) => {
    const msg = c.querySelector(".erro-msg"), inp = c.querySelector("input,select,textarea");
    if (msg && inp) { if (!msg.id) msg.id = "erro-" + k; if (!inp.getAttribute("aria-describedby")) inp.setAttribute("aria-describedby", msg.id); }
  });

  prepararEndereco("origem"); prepararEndereco("destino");
  $("#nome").value = ler("nome"); $("#tel").value = ler("tel");
  restaurarRascunho();
  renderLista(); renderSimulador("#simPasso2", true); atualizarResumoNav();
  if (estado.origem.coord || estado.destino.coord) setTimeout(desenharMapa, 300);
  if (estado.origem.coord && estado.destino.coord) garantirRota().catch(() => {});

  // Lista de itens: + / − e painel de medidas
  const aoClicarMedidas = e => {
    const med = e.target.closest("[data-medidas]");
    if (med) { abrirFolha(med.dataset.medidas, med.dataset.substituir); return true; }
    return false;
  };
  $("#listaItens").addEventListener("click", e => {
    if (aoClicarMedidas(e)) return;
    const b = e.target.closest("button[data-d]"); if (!b) return;
    const l = b.closest(".linha");
    mudarQtd(l.dataset.uid, +b.dataset.d, l.dataset.tipo);
  });
  $("#simPasso2").addEventListener("click", aoClicarMedidas);
  $("#busca").addEventListener("input", e => { estado.busca = e.target.value.trim(); renderFiltros(); renderLista(); });
  $$(".aba").forEach(b => {
    b.addEventListener("click", () => { if (estado.busca) { estado.busca = ""; $("#busca").value = ""; } trocarAba(b.dataset.aba); });
    b.addEventListener("keydown", e => { if (e.key === "ArrowRight" || e.key === "ArrowLeft") { e.preventDefault(); trocarAba(estado.aba === "civil" ? "industrial" : "civil", true); } });
  });
  $("#filtros").addEventListener("click", e => { const f = e.target.closest("[data-filtro]"); if (f) { estado.filtro = f.dataset.filtro; renderFiltros(); renderLista(); } });
  $("#suaCarga").addEventListener("click", e => {
    const rm = e.target.closest("[data-rm]");
    if (rm) { const ent = estado.selecao.get(rm.dataset.rm); estado.ultimaAcao = ent ? `${nomeEntrada(ent)} removido.` : ""; estado.selecao.delete(rm.dataset.rm); recalcular(); return; }
    const ir = e.target.closest("[data-ir-aba]"); if (ir) { estado.busca = ""; $("#busca").value = ""; trocarAba(ir.dataset.irAba); }
  });
  // Viagens e aproximação dentro dos simuladores
  document.addEventListener("click", e => {
    const t = e.target.closest("[data-viagem]");
    const z = e.target.closest("[data-zoom]");
    if (!t && !z) return;
    if (t) estado.viagemVista = +t.dataset.viagem;
    if (z) estado.zoom = z.dataset.zoom;
    renderSimulador("#simPasso2", false);
    if (estado.passo === 3) renderSimulador("#simResultado", false);
  });
  document.addEventListener("toggle", e => { if (e.target.classList?.contains("cuidados")) estado.cuidadosAbertos = e.target.open; }, true);
  $("#resumoNav").addEventListener("click", () => $("#simPasso2").scrollIntoView({ behavior: "smooth", block: "start" }));
  $("#btnDescartar").addEventListener("click", () => { limparOrcamento(); irPara(0); });

  // Painel de medidas
  $("#folha").addEventListener("input", atualizarFolha);
  $("#folha").addEventListener("change", atualizarFolha);
  $("#folha").addEventListener("keydown", e => prenderFoco($("#folha"), e));
  $("#folhaMenos").addEventListener("click", () => { folha.qtd = Math.max(1, folha.qtd - 1); $("#folhaQtd").textContent = folha.qtd; atualizarFolha(); });
  $("#folhaMais").addEventListener("click", () => { folha.qtd = Math.min(40, folha.qtd + 1); $("#folhaQtd").textContent = folha.qtd; atualizarFolha(); });
  $("#folhaAdd").addEventListener("click", confirmarFolha);
  $("#folhaFechar").addEventListener("click", fecharFolha);
  $("#folhaFundo").addEventListener("click", fecharFolha);

  // Galeria
  visor.botoes = $$("#fotos button[data-foto]");
  visor.botoes.forEach((b, i) => b.addEventListener("click", () => abrirFoto(i)));
  $("#visorFechar").addEventListener("click", fecharFoto);
  $("#visorAnt").addEventListener("click", () => mostrarFoto(visor.i - 1));
  $("#visorProx").addEventListener("click", () => mostrarFoto(visor.i + 1));
  $("#visor").addEventListener("keydown", e => prenderFoco($("#visor"), e));
  let toqueX = null;
  $("#visorPalco").addEventListener("pointerdown", e => { toqueX = e.clientX; });
  $("#visorPalco").addEventListener("pointerup", e => {
    if (toqueX === null) return;
    const dx = e.clientX - toqueX; toqueX = null;
    if (Math.abs(dx) > 50) mostrarFoto(visor.i + (dx < 0 ? 1 : -1));
  });
  $("#visorPalco").addEventListener("click", e => { if (e.target.id === "visorPalco") fecharFoto(); });
  $("#visorPalco").addEventListener("dragstart", e => e.preventDefault());
  $("#visorPalco").addEventListener("pointercancel", () => { toqueX = null; });

  document.addEventListener("keydown", e => {
    if (!$("#visor").hidden) {
      if (e.key === "Escape") fecharFoto();
      else if (e.key === "ArrowRight") mostrarFoto(visor.i + 1);
      else if (e.key === "ArrowLeft") mostrarFoto(visor.i - 1);
      return;
    }
    if (e.key === "Escape" && !$("#folha").hidden) fecharFolha();
  });

  ["origem", "destino"].forEach(k => {
    $("#num-" + k).addEventListener("input", () => { $("#c-num-" + k).classList.remove("erro"); sincronizarAria(); if (!$$(".step.on .campo.erro").length) $("#erroGeral").style.display = "none"; salvarRascunho(); });
    $("#apto-" + k).addEventListener("input", salvarRascunho);
  });
  ["escada", "outroDesc", "data", "obs"].forEach(id => $("#" + id).addEventListener("change", salvarRascunho));
  $$("input[name=ajud]").forEach(r => r.addEventListener("change", () => { renderSimulador("#simPasso2", false); atualizarResumoNav(); salvarRascunho(); }));
  $$("input[name=periodo]").forEach(r => r.addEventListener("change", salvarRascunho));
  $("#data").min = hoje();
  $("#nome").addEventListener("input", e => { salvar("nome", e.target.value.trim()); $("#c-nome").classList.remove("erro"); sincronizarAria(); });
  $("#tel").addEventListener("input", e => { e.target.value = mascaraTel(e.target.value); salvar("tel", e.target.value); $("#c-tel").classList.remove("erro"); sincronizarAria(); });
  $("#data").addEventListener("change", () => { $("#c-data").classList.remove("erro"); sincronizarAria(); });

  $("#btnProximo").addEventListener("click", async () => { if (await validarPasso(estado.passo)) irPara(estado.passo + 1); });
  $("#btnVoltar").addEventListener("click", () => irPara(estado.passo - 1));
  $$("[data-ir]").forEach(b => b.addEventListener("click", () => irPara(+b.dataset.ir)));

  $("#btnLocal").addEventListener("click", () => {
    const b = $("#btnLocal");
    if (!navigator.geolocation) { erro("Seu celular não deixou pegar a localização. Escreva o endereço."); return; }
    b.textContent = "Pegando sua localização…";
    navigator.geolocation.getCurrentPosition(async pos => {
      const { latitude: lat, longitude: lon } = pos.coords;
      let texto = "Minha localização";
      try { texto = (await enderecoDoPonto(lat, lon)) || texto; } catch {}
      $("#origem").value = texto;
      estado.origem = { texto, coord: { lat, lon }, props: {} };
      $("#c-origem").classList.remove("erro"); $("#c-origem").classList.add("valido");
      b.textContent = "Usar o lugar onde estou agora";
      enderecoMudou(); salvarRascunho();
    }, () => {
      b.textContent = "Usar o lugar onde estou agora";
      erro("Não conseguimos pegar sua localização. Escreva o endereço.");
    }, { enableHighAccuracy: true, timeout: 10000 });
  });

  $("#btnPedido").addEventListener("click", () => { abrirWhatsApp(mensagemWhatsApp()); $("#enviado").style.display = "block"; });
  $("#btnCopiarCodigo").addEventListener("click", e => copiar($("#pixCodigo").textContent, e.target, "Copiar código"));
  $("#btnCopiarChave").addEventListener("click", e => copiar(CONFIG.chavePix, e.target, "Copiar chave"));
  $("#btnNovo").addEventListener("click", () => { limparOrcamento(); irPara(0); });
  irPara(0, { foco: false });
});

if ("serviceWorker" in navigator) navigator.serviceWorker.register("./sw.js?v=10");
