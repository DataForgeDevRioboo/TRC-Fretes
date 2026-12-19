/*!
 * simulador.js — Vista aérea da Saveiro com a carga desenhada em escala
 * Usa as medidas do objeto Veiculo (carga.js). Frente à esquerda, caçamba à direita.
 * Unidade do desenho: centímetros.
 */
(function (raiz) {
  "use strict";

  /* Ícones simples (24×24, traço) para o catálogo */
  const ICONES = {
    geladeira: '<rect x="6" y="2.5" width="12" height="19" rx="2"/><path d="M6 9.5h12M9 5.5v2M9 12.5v3"/>',
    fogao: '<rect x="4" y="6" width="16" height="15" rx="1.5"/><circle cx="9" cy="10.5" r="1.8"/><circle cx="15" cy="10.5" r="1.8"/><path d="M4 15h16M6 3.5h12"/>',
    maquina: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="13" r="4.2"/><path d="M8 6h2"/>',
    tv: '<rect x="2.5" y="4.5" width="19" height="12.5" rx="1.5"/><path d="M8 20.5h8M12 17v3.5"/>',
    sofa: '<path d="M4 11V8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3"/><path d="M2.5 12a1.5 1.5 0 0 1 3 0v2h13v-2a1.5 1.5 0 0 1 3 0v5h-19z"/><path d="M5 17v2M19 17v2"/>',
    armario: '<rect x="5" y="3" width="14" height="17" rx="1.5"/><path d="M12 3v17M10 11v2M14 11v2M7 20v1.5M17 20v1.5"/>',
    mesa: '<path d="M3 9h18M5 9v10M19 9v10M3 9l2-3h14l2 3"/>',
    cadeira: '<path d="M7 3v9h10V3M7 12v8M17 12v8M7 16h10"/>',
    colchao: '<rect x="2.5" y="8" width="19" height="8" rx="2.5"/><path d="M6.5 8v8M2.5 12h19" opacity=".5"/>',
    caixa: '<path d="M3.5 8 12 4l8.5 4v8.5L12 20.5 3.5 16.5z"/><path d="M3.5 8 12 12l8.5-4M12 12v8.5"/>',
    bicicleta: '<circle cx="6" cy="16" r="3.5"/><circle cx="18" cy="16" r="3.5"/><path d="M6 16l4-7h6l2 7M10 9l3 7h-7M9 6h3"/>',
    outro: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    tubo: '<ellipse cx="5.5" cy="12" rx="2.5" ry="4"/><path d="M5.5 8h13a2.5 4 0 0 1 0 8h-13"/><ellipse cx="5.5" cy="12" rx="1" ry="1.8"/>',
    saco: '<path d="M7 6.5 8 3.5h8l1 3M6 6.5h12l1.5 13a1.5 1.5 0 0 1-1.5 1.5H6a1.5 1.5 0 0 1-1.5-1.5z"/>',
    entulho: '<path d="M2.5 19.5h19l-3.5-6-3 2-3.5-6-4 5-2-2z"/><path d="M14 6l1-2M17 8l2-1"/>',
    bloco: '<rect x="3" y="7" width="18" height="10" rx="1"/><rect x="6" y="9.5" width="4.5" height="5"/><rect x="13.5" y="9.5" width="4.5" height="5"/>',
    inox: '<path d="M4 8h16l-1.5 10.5a2 2 0 0 1-2 1.5h-9a2 2 0 0 1-2-1.5z"/><path d="M2.5 8h19M9 4.5h6"/>',
    chapa: '<path d="M3 15.5 9 9h12l-6 6.5z"/><path d="M3 15.5v2h12l6-6.5v-2"/>',
    tambor: '<ellipse cx="12" cy="5" rx="6.5" ry="2.2"/><path d="M5.5 5v14c0 1.2 2.9 2.2 6.5 2.2s6.5-1 6.5-2.2V5M5.5 10c0 1.2 2.9 2.2 6.5 2.2s6.5-1 6.5-2.2M5.5 14.5c0 1.2 2.9 2.2 6.5 2.2s6.5-1 6.5-2.2"/>',
    motor: '<rect x="4" y="7" width="12" height="10" rx="2"/><path d="M16 10.5h4v3h-4M7 7V5h6v2M4 19.5h12M7 10v4M10 10v4M13 10v4"/>',
    estrutura: '<path d="M3 20 12 4l9 16zM7.5 12h9M5.2 16h13.6M12 4v16"/>',
    equip: '<path d="M14.5 6.5a3.5 3.5 0 0 0-4.9 4.2L4 16.3V20h3.7l5.6-5.6a3.5 3.5 0 0 0 4.2-4.9l-2 2-2-2z"/>',
    palete: '<path d="M2.5 9h19M2.5 13h19M2.5 17h19M4 9v8M12 9v8M20 9v8"/>',
    bobina: '<circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="5.8" opacity=".5"/>',
    viga: '<path d="M4 5.5h16M4 18.5h16M12 5.5v13"/><path d="M4 5.5v2M20 5.5v2M4 18.5v-2M20 18.5v-2" opacity=".6"/>',
    moto: '<circle cx="5.5" cy="16.5" r="3"/><circle cx="18.5" cy="16.5" r="3"/><path d="M5.5 16.5 9 10h5l4.5 6.5M14 10l-1-3h3M9 10 7 8H4.5"/>',
    peca: '<circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="6.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M5.3 18.7l2.1-2.1M16.6 7.4l2.1-2.1"/>'
  };
  const icone = (k, cls = "ico-svg") => `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[k] || ICONES.outro}</svg>`;

  const esc = s => String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  /**
   * Desenha a Saveiro vista de cima com os itens de uma viagem.
   * @param {object} v Veiculo
   * @param {object|null} viagem ResultadoSimulacao (ou null para caçamba vazia)
   * @param {object} opcoes { numeros: Map(grupo → número), novos: Set(ids) }
   */
  function desenharSaveiro(v, viagem, opcoes = {}) {
    const numeros = opcoes.numeros || new Map(), novos = opcoes.novos || new Set();
    const CL = v.comprimentoExterno * 100, CW = v.larguraExterna * 100;
    const L = v.comprimento * 100, W = v.largura * 100, recuo = v.recuoTampa * 100;
    const extra = Math.max(0, (v.comprimentoMaxCarga - v.comprimento - v.recuoTampa) * 100);
    const VX = 26, MY = 24, larguraTotal = VX + CL + extra + 34, alturaTotal = MY * 2 + CW;
    const bx = VX + CL - recuo - L, by = MY + (CW - W) / 2;
    const fim = VX + CL;
    const eixoD = VX + (CL - v.entreEixos * 100 - v.balancoTraseiro * 100), eixoT = eixoD + v.entreEixos * 100;

    const todos = viagem ? viagem.alocados : [];
    const ordem = (a, b) => a.posicao.z - b.posicao.z || (b.dimensoes.comprimento * b.dimensoes.largura) - (a.dimensoes.comprimento * a.dimensoes.largura);
    const alocados = todos.filter(a => !a.sobreCabine).sort(ordem).concat(todos.filter(a => a.sobreCabine).sort(ordem)); // rack por cima de tudo
    const tampaAberta = alocados.some(a => a.passaDaTampa > 0.005);
    const temRack = alocados.some(a => a.sobreCabine);

    // Modo "caçamba de perto": recorta da traseira da cabine até o limite de carga (celular),
    // sem distorcer a escala. Itens no rack puxam o recorte para a frente.
    let vx = 0, vw = larguraTotal;
    if (opcoes.modo === "cacamba") {
      const iniItens = Math.min(Infinity, ...todos.map(a => bx + a.posicao.x * 100));
      vx = Math.max(0, Math.min(bx - 46, iniItens - 8));
      vw = larguraTotal - vx;
    }
    const rotulo = viagem && todos.length ? `Saveiro vista de cima com ${todos.length} ${todos.length === 1 ? "item" : "itens"} na carga` : "Saveiro vista de cima, caçamba vazia";
    let s = `<svg viewBox="${vx.toFixed(1)} 0 ${vw.toFixed(1)} ${alturaTotal.toFixed(1)}" class="saveiro${opcoes.modo === "cacamba" ? " perto" : ""}" role="img" aria-label="${rotulo}">
    <defs>
      <linearGradient id="vidro" x1="0" x2="1"><stop offset="0" stop-color="#55626e"/><stop offset="1" stop-color="#7a8794"/></linearGradient>
      <linearGradient id="lataria" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4f5f6"/><stop offset=".5" stop-color="#fbfbfc"/><stop offset="1" stop-color="#eceef0"/></linearGradient>
      <pattern id="listras" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="4" height="8" fill="rgba(240,180,41,.55)"/></pattern>
      <pattern id="frisos" width="9" height="${W}" patternUnits="userSpaceOnUse"><rect width="9" height="${W}" fill="#474f57"/><rect x="0" width="2" height="${W}" fill="#3e454c"/></pattern>
    </defs>`;

    // Rodas (aparecem pouco por baixo da lataria)
    for (const ex of [eixoD, eixoT]) {
      s += `<rect x="${ex - 31}" y="${MY - 3}" width="62" height="16" rx="6" fill="#2b3035"/><rect x="${ex - 31}" y="${MY + CW - 13}" width="62" height="16" rx="6" fill="#2b3035"/>`;
    }
    // Sombra e lataria
    const corpo = `M${VX + 44},${MY} L${fim - 16},${MY} Q${fim},${MY} ${fim},${MY + 16} L${fim},${MY + CW - 16} Q${fim},${MY + CW} ${fim - 16},${MY + CW} L${VX + 44},${MY + CW} C${VX + 10},${MY + CW} ${VX},${MY + CW - 24} ${VX},${MY + CW - 56} L${VX},${MY + 56} C${VX},${MY + 24} ${VX + 10},${MY} ${VX + 44},${MY} Z`;
    s += `<path d="${corpo}" fill="url(#lataria)" stroke="#b7bec6" stroke-width="1.4"/>`;
    // Capô, faróis e grade
    s += `<path d="M${VX + 30},${MY + 30} C${VX + 70},${MY + 34} ${VX + 100},${MY + 36} ${VX + 124},${MY + 40}" stroke="#d9dde2" fill="none" stroke-width="1.4"/>
          <path d="M${VX + 30},${MY + CW - 30} C${VX + 70},${MY + CW - 34} ${VX + 100},${MY + CW - 36} ${VX + 124},${MY + CW - 40}" stroke="#d9dde2" fill="none" stroke-width="1.4"/>
          <path d="M${VX + 6},${MY + 30} q2,-14 18,-20 l6,16 z" fill="#fff" stroke="#c3c9cf"/>
          <path d="M${VX + 6},${MY + CW - 30} q2,14 18,20 l6,-16 z" fill="#fff" stroke="#c3c9cf"/>
          <circle cx="${VX + 9}" cy="${MY + CW / 2}" r="5" fill="none" stroke="#aab2ba" stroke-width="1.3"/>`;
    // Retrovisores
    s += `<path d="M${VX + 136},${MY + 4} q-2,-14 10,-16 q10,-1 12,6 l-4,10 z" fill="#e6e9ec" stroke="#b7bec6"/>
          <path d="M${VX + 136},${MY + CW - 4} q-2,14 10,16 q10,1 12,-6 l-4,-10 z" fill="#e6e9ec" stroke="#b7bec6"/>`;
    // Para-brisa, teto, vidros laterais e vidro traseiro
    s += `<path d="M${VX + 128},${MY + 15} L${VX + 182},${MY + 25} L${VX + 182},${MY + CW - 25} L${VX + 128},${MY + CW - 15} Q${VX + 120},${MY + CW / 2} ${VX + 128},${MY + 15} Z" fill="url(#vidro)" opacity=".92"/>
          <rect x="${VX + 150}" y="${MY + 7}" width="104" height="9" rx="3" fill="#6b7783" opacity=".55"/>
          <rect x="${VX + 150}" y="${MY + CW - 16}" width="104" height="9" rx="3" fill="#6b7783" opacity=".55"/>
          <rect x="${VX + 182}" y="${MY + 23}" width="70" height="${CW - 46}" rx="10" fill="#fafbfb" stroke="#cdd2d7"/>
          <rect x="${VX + 192}" y="${MY + 12}" width="5" height="${CW - 24}" rx="2" fill="${temRack ? "#3b434b" : "#9aa2aa"}"/>
          <rect x="${VX + 240}" y="${MY + 12}" width="5" height="${CW - 24}" rx="2" fill="${temRack ? "#3b434b" : "#9aa2aa"}"/>
          <path d="M${VX + 252},${MY + 26} L${bx - 10},${MY + 31} L${bx - 10},${MY + CW - 31} L${VX + 252},${MY + CW - 26} Z" fill="url(#vidro)" opacity=".85"/>`;
    // Caçamba: parede da cabine, laterais, piso com frisos
    s += `<rect x="${bx - 7}" y="${by - 2}" width="7" height="${W + 4}" fill="#cfd4d9"/>
          <rect x="${bx}" y="${by}" width="${L}" height="${W}" fill="url(#frisos)" rx="2"/>
          <rect x="${bx}" y="${by}" width="${L}" height="${W}" fill="none" stroke="#2d3339" stroke-width="1.2" rx="2"/>`;
    // Caixas de roda
    for (const o of v.obstaculos) s += `<rect x="${bx + o.x * 100}" y="${by + o.y * 100}" width="${o.dx * 100}" height="${o.dy * 100}" rx="5" fill="#5d666e"/>`;
    // Tampa (fechada ou aberta) e lanternas
    if (tampaAberta) {
      s += `<rect x="${bx + L}" y="${by - 2}" width="${recuo}" height="${W + 4}" fill="#9aa2aa"/>
            <rect x="${fim}" y="${by - 2}" width="42" height="${W + 4}" rx="3" fill="#eef0f2" stroke="#b7bec6"/>`;
    } else {
      s += `<rect x="${bx + L}" y="${by - 4}" width="${recuo + 1}" height="${W + 8}" rx="2" fill="#dfe3e7" stroke="#b7bec6"/>`;
    }
    s += `<rect x="${fim - 7}" y="${MY + 9}" width="7" height="22" rx="2" fill="#cf4b43" opacity=".9"/>
          <rect x="${fim - 7}" y="${MY + CW - 31}" width="7" height="22" rx="2" fill="#cf4b43" opacity=".9"/>`;

    // Limite legal (só aparece quando alguma carga passa da tampa)
    if (tampaAberta || alocados.some(a => a.passaDaTraseira > 0.005)) {
      const lim = bx + v.comprimentoMaxCarga * 100;
      s += `<line x1="${lim}" y1="${MY - 8}" x2="${lim}" y2="${MY + CW + 8}" stroke="#c0392b" stroke-width="1.2" stroke-dasharray="5 5" opacity=".7"/>
            <text x="${lim - 4}" y="${MY - 11}" font-size="10" fill="#a93226" text-anchor="end">limite</text>`;
    }

    // Itens
    let i = 0;
    const numerados = new Set();
    for (const a of alocados) {
      const x = bx + a.posicao.x * 100, y = by + a.posicao.y * 100;
      const dx = a.dimensoes.comprimento * 100, dy = a.dimensoes.largura * 100;
      const atencao = a.ressalvas.some(r => ["tampa", "borda", "altura", "muito_pesado"].includes(r.codigo));
      const emCima = a.posicao.z > 0.001;
      const cls = `it${a.sobreCabine ? " rack" : atencao ? " aten" : ""}${emCima && !a.sobreCabine ? " cima" : ""}${novos.has(a.id) ? " novo" : ""}`;
      const n = numeros.get(a.grupo) || "";
      const r = Math.min(9, Math.min(dx, dy) / 2 - 1);
      s += `<g class="${cls}" style="--d:${Math.min(i, 12) * 35}ms"><title>${esc(a.nome)} — ${esc(a.orientacao)}${emCima && !a.sobreCabine ? ", em cima de outro item" : ""}</title>
        <rect x="${x + 0.8}" y="${y + 0.8}" width="${Math.max(1, dx - 1.6)}" height="${Math.max(1, dy - 1.6)}" rx="${Math.min(4, Math.min(dx, dy) / 4)}" class="it-corpo"/>`;
      const passa = a.sobreCabine ? a.passaDaTraseira : a.passaDaTampa;
      if (passa > 0.005) {
        const ini = a.sobreCabine ? fim : bx + L;
        s += `<rect x="${ini}" y="${y + 0.8}" width="${x + dx - ini - 0.8}" height="${Math.max(1, dy - 1.6)}" fill="url(#listras)"/>
              <path d="M${x + dx},${y + dy / 2 - 7} l12,7 l-12,7 z" fill="#c2410c"/>`;
      }
      const fino = r < 6;
      if (n && !(fino && numerados.has(a.grupo))) {
        // Peça fina (cano, chapa de lado): um número só por grupo, na ponta da frente
        if (fino) numerados.add(a.grupo);
        const rr = fino ? 6.5 : r;
        const cx = fino ? x + Math.min(10, dx / 2) : x + dx / 2, cy = y + dy / 2;
        s += `<circle cx="${cx}" cy="${cy}" r="${rr}" class="it-num"/><text x="${cx}" y="${cy}" font-size="${(rr * 1.15).toFixed(1)}" text-anchor="middle" dominant-baseline="central" class="it-txt">${n}</text>`;
      }
      s += `</g>`;
      i++;
    }
    s += `</svg>`;
    return s;
  }

  raiz.Simulador = { desenharSaveiro, ICONES, icone };
})(typeof globalThis !== "undefined" ? globalThis : this);
