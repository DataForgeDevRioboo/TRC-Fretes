/*!
 * carga.js — Cálculo e validação de carga para caçamba de picape
 * Caso base: VW Saveiro Trendline 2020, cabine simples (CS)
 *
 * O que o módulo faz:
 *  - Decide se cada item cabe na caçamba considerando medidas reais, caixas de roda,
 *    peso, regras físicas (empilhável, pode deitar, pode apoiar na borda) e o limite
 *    legal para carga que passa da traseira.
 *  - Classifica cada item em: compatível, compatível com ressalvas ou incompatível.
 *  - Distribui tudo no menor número de viagens que encontrar.
 *  - Estima peso a partir das medidas (densidade do material ou peso médio do tipo).
 *
 * Algoritmo de alocação: First Fit Decreasing (FFD) com pontos extremos.
 *  1. Ordena: não-empilháveis primeiro, depois maior volume, depois maior peso.
 *  2. Gera pontos candidatos nas bordas dos itens já colocados (e das caixas de roda),
 *     no piso, na altura da borda e encostados nas laterais.
 *  3. Testa cada orientação permitida do ponto mais baixo e mais perto da cabine
 *     para o mais alto e mais perto da tampa; fica com a primeira posição válida.
 *  4. Se não cabe em nenhuma viagem aberta, abre outra. Repete com ordenações
 *     alternativas e fica com o plano de menos viagens.
 *
 * Coordenadas (metros): x = comprimento (0 = parede da cabine), y = largura
 * (0 = lateral esquerda), z = altura (0 = piso da caçamba).
 *
 * Funciona no navegador (window.Carga) e no Node (module.exports).
 */
(function (raiz, fabrica) {
  const api = fabrica();
  if (typeof module === "object" && module.exports) module.exports = api;
  else raiz.Carga = api;
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const EPS = 1e-6;
  const arred = (n, casas = 2) => Math.round(n * 10 ** casas) / 10 ** casas;
  const unicosOrdenados = arr => [...new Set(arr.map(v => arred(v, 6)))].sort((a, b) => a - b);
  const m = n => n.toFixed(2).replace(".", ",") + " m";

  /* =====================================================================
     GEOMETRIA
     ===================================================================== */
  function areaComum(a, b) {
    const ix = Math.min(a.x + a.dx, b.x + b.dx) - Math.max(a.x, b.x);
    const iy = Math.min(a.y + a.dy, b.y + b.dy) - Math.max(a.y, b.y);
    return ix > EPS && iy > EPS ? ix * iy : 0;
  }
  function colidem(a, b) {
    return a.x < b.x + b.dx - EPS && b.x < a.x + a.dx - EPS &&
           a.y < b.y + b.dy - EPS && b.y < a.y + a.dy - EPS &&
           a.z < b.z + b.dz - EPS && b.z < a.z + a.dz - EPS;
  }

  /* =====================================================================
     VEÍCULO
     Cada parâmetro tem uma origem declarada em FONTES (oficial, referência,
     estimativa, legal ou regra do negócio). Não invente números oficiais:
     ajuste aqui quando tiver a medida real.
     ===================================================================== */
  const FONTES = {
    comprimentoExterno: "oficial — ficha técnica Saveiro Trendline 1.6 CS 2020 (4.474 mm)",
    larguraExterna: "oficial — ficha técnica, largura sem retrovisores (1.713 mm)",
    entreEixos: "oficial — ficha técnica (2.753 mm)",
    capacidadeKg: "oficial — carga útil da ficha técnica (715 kg)",
    comprimento: "referência — medida da caçamba informada pelo cliente (confirmar com trena)",
    largura: "referência — largura máxima da caçamba informada pelo cliente",
    vaoCaixasDeRoda: "referência — vão entre as caixas de roda informado pelo cliente",
    alturaBorda: "referência — altura do piso até a borda informada pelo cliente",
    alturaAcimaBorda: "regra do negócio — altura extra aceita acima da borda (total 1,60 m)",
    alturaMaxComRessalva: "regra do negócio — altura máxima para itens altos que viajam em pé com amarração (ex.: geladeira duplex)",
    caixaDeRoda: "estimativa — posição e altura das caixas de roda dentro da caçamba",
    balancoTraseiro: "estimativa — distância do eixo traseiro até a traseira do veículo",
    recuoTampa: "estimativa — distância da tampa fechada até a traseira do veículo",
    larguraMaxSobreBorda: "estimativa operacional — largura de itens apoiados sobre as laterais (não pode passar da largura do veículo)",
    larguraSobreCabine: "estimativa — largura útil do rack sobre a cabine (a carga não pode passar da largura da carroceria)",
    alturaMaxSobreCabine: "legal/estimativa — Res. CONTRAN 955/2022: carga sobre o teto até 50 cm de altura (descontado o rack, estimado em 8 cm)",
    alturaRackAcimaDoPiso: "estimativa — altura do rack da cabine em relação ao piso da caçamba",
    capacidadeSobreCabineKg: "estimativa — peso máximo apoiado no rack da cabine + traseira",
    fatorBalancoLegal: "legal — Res. CONTRAN 955/2022, art. 7º: balanço traseiro com carga até 60% do entre-eixos"
  };

  class Veiculo {
    constructor(cfg = {}) {
      Object.assign(this, {
        nome: "VW Saveiro Trendline 2020 CS",
        // Oficiais
        comprimentoExterno: 4.474, larguraExterna: 1.713, entreEixos: 2.753, capacidadeKg: 715,
        // Referência (caçamba)
        comprimento: 1.71, largura: 1.24, vaoCaixasDeRoda: 1.00, alturaBorda: 0.56,
        // Regras do negócio
        alturaAcimaBorda: 1.04, alturaMaxComRessalva: 1.90,
        // Estimativas
        caixaDeRoda: { inicio: 0.58, comprimento: 0.70, altura: 0.25 },
        balancoTraseiro: 0.86, recuoTampa: 0.05, larguraMaxSobreBorda: 1.65,
        // Rack sobre a cabine (canos, chapas e peças compridas, com a tampa fechada)
        temRackSobreCabine: true, larguraSobreCabine: 1.25, alturaMaxSobreCabine: 0.42, capacidadeSobreCabineKg: 100,
        alturaRackAcimaDoPiso: 0.85, // altura das barras do rack medida do piso da caçamba (estimativa)
        // Legal
        fatorBalancoLegal: 0.60,
        apoioMinimo: 0.5
      }, cfg);
      for (const k of ["comprimento", "largura", "alturaBorda", "alturaAcimaBorda", "capacidadeKg", "entreEixos"]) {
        if (!(this[k] > 0)) throw new Error(`Veiculo: "${k}" deve ser maior que zero`);
      }
      if (this.larguraMaxSobreBorda > this.larguraExterna) throw new Error("Veiculo: larguraMaxSobreBorda não pode passar da largura do veículo");
      if (this.vaoCaixasDeRoda > this.largura) throw new Error("Veiculo: vão entre caixas de roda maior que a largura");
    }
    get alturaTotal() { return this.alturaBorda + this.alturaAcimaBorda; }
    get folgaLateral() { return Math.max(0, (this.larguraMaxSobreBorda - this.largura) / 2); }
    /** Quanto a carga pode passar da traseira do veículo pela regra legal. */
    get balancoExtraLegal() { return Math.max(0, this.fatorBalancoLegal * this.entreEixos - this.balancoTraseiro); }
    /** Comprimento máximo de carga medido a partir da parede da cabine. */
    get comprimentoMaxCarga() { return this.comprimento + this.recuoTampa + this.balancoExtraLegal; }
    /** Frente do veículo, medida a partir da parede da cabine (valor negativo). */
    get xFrenteVeiculo() { return -(this.comprimentoExterno - this.recuoTampa - this.comprimento); }
    /** Comprimento máximo de peça por cima da cabine: da frente do carro até o limite legal atrás. */
    get comprimentoMaxSobreCabine() { return this.comprimentoMaxCarga - this.xFrenteVeiculo; }
    /** Caixas de roda como blocos fixos dentro da caçamba. */
    get obstaculos() {
      const cr = this.caixaDeRoda, lado = (this.largura - this.vaoCaixasDeRoda) / 2;
      if (!cr || lado <= EPS) return [];
      return [
        { x: cr.inicio, y: 0, z: 0, dx: cr.comprimento, dy: lado, dz: cr.altura },
        { x: cr.inicio, y: this.largura - lado, z: 0, dx: cr.comprimento, dy: lado, dz: cr.altura }
      ];
    }
  }

  /* =====================================================================
     ITEM
     ===================================================================== */
  let contadorId = 0;
  class ItemCarga {
    /**
     * Medidas na posição normal de uso (metros) e peso (kg).
     * Flags físicas:
     *  empilhavel               nada pode ficar acima se false
     *  pode_deitar              pode tombar (girar nos eixos X/Z)
     *  pode_apoiar_borda        pode viajar deitado por cima das laterais
     *  pode_ultrapassar_traseira pode passar da tampa (carga comprida, tampa aberta)
     *  pode_exceder_altura      pode passar da altura normal até alturaMaxComRessalva
     *  vai_sobre_cabine         peça comprida (cano, chapa, perfil): se não cabe na caçamba,
     *                           vai por cima da cabine, no rack, com a tampa fechada
     *  granel                   material solto: coberto, sem passar da borda
     *  apoio_minimo             fração da base que precisa estar apoiada (padrão do veículo)
     *  perigoso_possivel        pode conter produto perigoso (gera aviso)
     *  observacao               aviso extra para o motorista
     *
     * Confiabilidade dos dados (muda o comportamento do sistema):
     *  pesoMin / pesoMax        faixa do peso; o limite de carga é conferido pelo pesoMax
     *  peso_padrao              peso conhecido e impresso (ex.: saco de cimento de 50 kg)
     *  peso_informado           peso digitado pelo cliente
     *  medidas_informadas       medidas digitadas pelo cliente
     *  dados_insuficientes      item genérico: sem medidas informadas vai para avaliação
     *  pede_confirmacao         pergunta que o cliente precisa confirmar (ex.: conteúdo do tambor)
     *  conteudo_confirmado      cliente confirmou a pergunta acima
     */
    constructor(p) {
      const { nome, comprimento, largura, altura, peso } = p;
      if (!nome) throw new Error("ItemCarga: nome obrigatório");
      for (const [k, v] of Object.entries({ comprimento, largura, altura })) {
        if (!(v > 0)) throw new Error(`ItemCarga "${nome}": ${k} deve ser maior que zero`);
      }
      if (!(peso >= 0)) throw new Error(`ItemCarga "${nome}": peso inválido`);
      Object.assign(this, {
        tipo: p.tipo || nome, grupo: p.grupo || p.tipo || nome, nome, comprimento, largura, altura, peso,
        empilhavel: p.empilhavel !== false, pode_deitar: !!p.pode_deitar, pode_apoiar_borda: !!p.pode_apoiar_borda,
        pode_ultrapassar_traseira: !!p.pode_ultrapassar_traseira, pode_exceder_altura: !!p.pode_exceder_altura,
        vai_sobre_cabine: !!p.vai_sobre_cabine,
        granel: !!p.granel, apoio_minimo: p.apoio_minimo ?? null, perigoso_possivel: !!p.perigoso_possivel,
        observacao: p.observacao || "",
        peso_padrao: !!p.peso_padrao, peso_informado: !!p.peso_informado, medidas_informadas: !!p.medidas_informadas,
        dados_insuficientes: !!p.dados_insuficientes, pede_confirmacao: p.pede_confirmacao || "", conteudo_confirmado: !!p.conteudo_confirmado
      });
      this.pesoMin = Math.min(peso, p.pesoMin ?? peso);
      this.pesoMax = Math.max(peso, p.pesoMax ?? peso);
      this.id = p.id || `item-${++contadorId}`;
    }
    get volume() { return this.comprimento * this.largura * this.altura; }
    /** Origem de cada informação: "confirmado" (padrão de fábrica ou informado pelo cliente) ou "estimativa". */
    get confianca() {
      return {
        peso: this.peso_informado || this.peso_padrao ? "confirmado" : "estimativa",
        medidas: this.medidas_informadas ? "confirmado" : "estimativa"
      };
    }
    get maiorMedida() { return Math.max(this.comprimento, this.largura, this.altura); }
    orientacoes() {
      const c = this.comprimento, l = this.largura, a = this.altura;
      const lista = [[c, l, a, "posição normal"], [l, c, a, "posição normal, girado 90°"]];
      if (this.pode_deitar) lista.push(
        [c, a, l, "tombado de costas"], [a, c, l, "tombado de costas, girado 90°"],
        [l, a, c, "tombado de lado"], [a, l, c, "tombado de lado, girado 90°"]);
      const vistos = new Set();
      return lista.filter(([dx, dy, dz]) => {
        const k = [dx, dy, dz].map(v => arred(v, 4)).join("x");
        if (vistos.has(k)) return false;
        vistos.add(k); return true;
      });
    }
  }

  /**
   * Um item aceita outro em cima, na posição em que está?
   * Colchão, box ou chapa em pé (de lado) não servem de apoio.
   */
  function empilhavelNaPosicao(a) {
    if (!a.item.empilhavel) return false;
    if (a.item.pode_apoiar_borda && a.dz > a.item.altura + 0.01) return false;
    const base = Math.min(a.dx, a.dy);
    if (base < 0.08 && a.dz > base * 3) return false;
    return true;
  }

  /* =====================================================================
     UMA VIAGEM
     ===================================================================== */
  class Viagem {
    constructor(veiculo) {
      this.veiculo = veiculo;
      this.fixos = veiculo.obstaculos.map(o => ({ ...o, fixo: true, item: { empilhavel: true, peso: 0, nome: "caixa de roda" } }));
      this.alocados = [];   // itens na caçamba
      this.rack = [];       // itens por cima da cabine
      this.peso = 0;        // soma das estimativas centrais
      this.pesoMax = 0;     // soma dos limites superiores (usado para não passar da capacidade)
    }
    get ocupados() { return this.fixos.concat(this.alocados); }
    get pesoRack() { return this.rack.reduce((t, a) => t + a.item.pesoMax, 0); }

    /** Peça comprida que não cabe deitada na caçamba vai por cima da cabine. */
    usaRack(item) {
      return item.vai_sobre_cabine && this.veiculo.temRackSobreCabine && item.maiorMedida > this.veiculo.comprimento + EPS;
    }

    tentarAlocar(item) {
      // Conservador: a viagem só aceita o item se, mesmo no pior caso da estimativa, não passar do limite
      if (this.pesoMax + item.pesoMax > this.veiculo.capacidadeKg + EPS) return null;
      const pos = this.usaRack(item) ? this._posicaoRack(item) : this._melhorPosicao(item);
      if (!pos) return null;
      (pos.sobreCabine ? this.rack : this.alocados).push(pos);
      this.peso += item.peso;
      this.pesoMax += item.pesoMax;
      return pos;
    }

    _alturaMax(item) {
      const v = this.veiculo;
      if (item.granel) return v.alturaBorda;
      const h = item.pode_exceder_altura ? Math.max(v.alturaTotal, v.alturaMaxComRessalva) : v.alturaTotal;
      return this.rack.length ? Math.min(h, Math.max(v.alturaBorda, v.alturaRackAcimaDoPiso)) : h;
    }
    /**
     * Com peças por cima da cabine, elas descem em linha reta do rack (na frente) até a
     * tampa fechada (atrás). O que vai na caçamba precisa ficar abaixo dessa linha.
     */
    _cabeSobLinhaDoRack(p) {
      const v = this.veiculo, Hr = Math.max(v.alturaBorda, v.alturaRackAcimaDoPiso), Hb = v.alturaBorda;
      const xFim = Math.min(p.x + p.dx, v.comprimento);
      const limite = Hr - (Hr - Hb) * (xFim / v.comprimento);
      return p.z + p.dz <= limite + EPS;
    }

    /**
     * Rack sobre a cabine: a peça vai deitada no sentido do comprimento, com a traseira
     * na altura da tampa fechada e a frente por cima da cabine, sem passar da frente do
     * carro. z aqui é a altura acima do rack (0 = apoiada nas barras).
     */
    _posicaoRack(item) {
      const v = this.veiculo, Hb = v.alturaBorda;
      if (this.pesoRack + item.pesoMax > v.capacidadeSobreCabineKg + EPS) return null;
      if (this.alocados.some(p => !this._cabeSobLinhaDoRack(p))) return null; // algo alto na caçamba bateria nas peças
      const len = item.maiorMedida;
      const xIni = v.xFrenteVeiculo, xFim = v.comprimentoMaxCarga, traseira = v.comprimento + v.recuoTampa;
      if (len > xFim - xIni + EPS) return null;
      const x = Math.max(xIni, traseira - len);
      const outras = [item.comprimento, item.largura, item.altura].sort((a, b) => b - a).slice(1);
      const secoes = [[outras[0], outras[1]], [outras[1], outras[0]]]; // [largura, altura]
      const Wr = v.larguraSobreCabine, y0 = (v.largura - Wr) / 2, Hr = v.alturaMaxSobreCabine;
      const zs = unicosOrdenados([0, ...this.rack.map(p => p.z + p.dz)]);
      for (const z of zs) {
        let melhor = null;
        for (const [dy, dz] of secoes) {
          if (dy > Wr + EPS || z + dz > Hr + EPS) continue;
          // A primeira peça vai no meio do rack; as outras encostam nas já colocadas
          const ys = this.rack.length ? unicosOrdenados([y0, y0 + Wr - dy, ...this.rack.map(p => p.y + p.dy), ...this.rack.map(p => p.y - dy)]) : [y0 + (Wr - dy) / 2];
          for (const y of ys) {
            if (y < y0 - EPS || y + dy > y0 + Wr + EPS) continue;
            const c = { x, y, z, dx: len, dy, dz };
            if (this.rack.some(p => colidem(c, p))) continue;
            if (z > EPS) {
              let area = 0;
              for (const p of this.rack) if (Math.abs(p.z + p.dz - z) < EPS) area += areaComum(c, p);
              if (area < 0.3 * len * dy - EPS) continue;
            }
            if (!melhor || dz < melhor.dz - EPS) melhor = { item, ...c, orientacao: "deitado por cima da cabine", zona: "sobre a cabine", sobreCabine: true };
            break;
          }
        }
        if (melhor) return melhor;
      }
      return null;
    }

    _melhorPosicao(item) {
      const v = this.veiculo, W = v.largura, Hb = v.alturaBorda, f = v.folgaLateral;
      const Hmax = this._alturaMax(item);
      const ocup = this.ocupados;
      const zs = unicosOrdenados([0, ...(item.pode_apoiar_borda ? [Hb] : []), ...ocup.map(p => p.z + p.dz)]).filter(z => z < Hmax - EPS);
      const xs = unicosOrdenados([0, ...ocup.map(p => p.x + p.dx)]);
      const ysBase = ocup.map(p => p.y + p.dy);
      const orient = item.orientacoes();
      for (const z of zs) {
        for (const x of xs) {
          let melhor = null;
          for (const [dx, dy, dz, desc] of orient) {
            if (z + dz > Hmax + EPS) continue;
            const extras = [0, W - dy, (W - dy) / 2];
            if (item.pode_apoiar_borda) extras.push(-f, W + f - dy);
            for (const y of unicosOrdenados([...extras, ...ysBase])) {
              const c = { x, y, z, dx, dy, dz };
              const zona = this._valida(item, c, Hmax);
              if (!zona) continue;
              if (!melhor || y < melhor.y - EPS || (Math.abs(y - melhor.y) < EPS && dx * dy < melhor.dx * melhor.dy - EPS)) {
                melhor = { item, ...c, orientacao: desc, zona };
              }
              break;
            }
          }
          if (melhor) return melhor;
        }
      }
      return null;
    }

    _valida(item, c, Hmax) {
      const v = this.veiculo, L = v.comprimento, W = v.largura, Hb = v.alturaBorda, f = v.folgaLateral;
      const Lmax = v.comprimentoMaxCarga;
      if (c.x < -EPS || c.z < -EPS || c.z + c.dz > Hmax + EPS) return null;
      const dentroLargura = c.y >= -EPS && c.y + c.dy <= W + EPS;
      const naColuna = dentroLargura && c.x + c.dx <= L + EPS;
      const centroNaCacamba = c.x + c.dx / 2 <= L + EPS; // metade do item, no mínimo, sobre a caçamba
      const naTraseira = !naColuna && dentroLargura && item.pode_ultrapassar_traseira && !item.granel &&
        c.x + c.dx <= Lmax + EPS && centroNaCacamba;
      const naBorda = !naColuna && !naTraseira && item.pode_apoiar_borda && c.z >= Hb - EPS &&
        c.y >= -f - EPS && c.y + c.dy <= W + f + EPS && c.x + c.dx <= Lmax + EPS && centroNaCacamba &&
        (c.x + c.dx <= L + EPS || item.pode_ultrapassar_traseira);
      if (!naColuna && !naTraseira && !naBorda) return null;
      if (this.rack.length && !this._cabeSobLinhaDoRack(c)) return null;

      for (const p of this.ocupados) {
        if (colidem(c, p)) return null;
        if (areaComum(c, p) > EPS) {
          if (!(p.fixo || empilhavelNaPosicao(p)) && c.z >= p.z + p.dz - EPS) return null;
          if (!empilhavelNaPosicao({ item, ...c }) && p.z >= c.z + c.dz - EPS) return null;
        }
      }

      // Peça fina em pé (chapa, placa, painel de lado) só fica de pé no piso
      const baseFina = Math.min(c.dx, c.dy);
      if (baseFina < 0.08 && c.dz > baseFina * 3 && c.z > EPS) return null;

      let apoiado = c.z <= EPS;
      if (!apoiado && item.pode_apoiar_borda && Math.abs(c.z - Hb) < EPS) {
        const cruzaLargura = c.y <= EPS && c.y + c.dy >= W - EPS;
        const cruzaComprimento = c.x <= EPS && Math.abs(c.x + c.dx - L) < 0.02; // frente até a tampa fechada
        apoiado = cruzaLargura || cruzaComprimento;
      }
      if (!apoiado) {
        let area = 0;
        for (const p of this.ocupados) if (Math.abs(p.z + p.dz - c.z) < EPS) area += areaComum(c, p);
        const minimo = item.apoio_minimo ?? v.apoioMinimo;
        apoiado = area >= minimo * c.dx * c.dy - EPS;
      }
      if (!apoiado) return null;

      if (naBorda) return "apoiado na borda";
      if (naTraseira) return "passando da tampa";
      if (c.z + c.dz > v.alturaTotal + EPS) return "acima da altura normal";
      return c.z + c.dz <= Hb + EPS ? "caçamba" : "caçamba + acima da borda";
    }
  }

  /* =====================================================================
     RESSALVAS E COMPATIBILIDADE
     ===================================================================== */
  const LIMITES_MANUSEIO = { pesado: 80, muitoPesado: 250 };

  /** Texto de cada aviso quando agrupado para vários itens. */
  const TEXTO_GERAL = {
    cabine: "Vai por cima da cabine, apoiado no rack e na traseira, bem amarrado e com a tampa fechada. Não pode passar da frente do carro nem atrapalhar a visão do motorista (Res. CONTRAN 955/2022).",
    traseira: "Passa da traseira do carro: precisa de sinalização (pano ou bandeira vermelha de dia, luz vermelha à noite).",
    tampa: "Passa da caçamba: vai com a tampa aberta, bem amarrado e com sinalização (pano ou bandeira vermelha de dia, luz vermelha à noite). Se cobrir lanterna ou placa, precisa de régua com placa (Res. CONTRAN 955/2022).",
    borda: "Vai deitado por cima da caçamba, apoiado nas laterais e amarrado.",
    altura: "Passa da altura normal de carga: viaja em pé, amarrado, com cuidado extra.",
    pesado: "Item pesado: precisa de pelo menos 2 pessoas para carregar.",
    muito_pesado: "Muito pesado: para colocar na Saveiro precisa de rampa, talha ou munck."
  };

  /** Avisos para um item já posicionado. */
  function ressalvasDaAlocacao(a, v) {
    const r = [], it = a.item;
    if (a.sobreCabine) {
      r.push({ codigo: "cabine", texto: TEXTO_GERAL.cabine });
      const atras = a.x + a.dx - (v.comprimento + v.recuoTampa);
      if (atras > 0.01) r.push({ codigo: "traseira", texto: `Passa ${m(atras)} da traseira do carro: precisa de sinalização (pano ou bandeira vermelha de dia, luz vermelha à noite).` });
      if (it.peso >= LIMITES_MANUSEIO.pesado) r.push({ codigo: "pesado", texto: `Pesado (${Math.round(it.peso)} kg): precisa de pelo menos 2 pessoas para subir no rack.` });
      if (it.observacao) r.push({ codigo: "obs:" + it.tipo, texto: it.observacao });
      return r;
    }
    const passa = a.x + a.dx - v.comprimento;
    if (passa > 0.01) r.push({ codigo: "tampa", texto: `Passa ${m(passa)} da caçamba: vai com a tampa aberta, bem amarrado e com sinalização (pano ou bandeira vermelha de dia, luz vermelha à noite). Se cobrir lanterna ou placa, precisa de régua com placa. Regra: Res. CONTRAN 955/2022.` });
    if (a.zona === "apoiado na borda") r.push({ codigo: "borda", texto: "Vai deitado por cima da caçamba, apoiado nas laterais e amarrado." });
    if (a.z + a.dz > v.alturaTotal + 0.01) r.push({ codigo: "altura", texto: `Passa da altura normal de carga (vai até ${m(a.z + a.dz)} do piso da caçamba). Viaja em pé, amarrado, com cuidado extra.` });
    if (it.granel) { /* material solto é carregado aos poucos: sem aviso de peso por porção */ }
    else if (it.peso >= LIMITES_MANUSEIO.muitoPesado) r.push({ codigo: "muito_pesado", texto: `Muito pesado (${Math.round(it.peso)} kg): para colocar na Saveiro precisa de rampa, talha ou munck.` });
    else if (it.peso >= LIMITES_MANUSEIO.pesado) r.push({ codigo: "pesado", texto: `Pesado (${Math.round(it.peso)} kg): precisa de pelo menos 2 pessoas para carregar.` });
    if (it.granel) r.push({ codigo: "granel", texto: "Material solto: vai coberto com lona e sem passar da borda da caçamba." });
    if (it.perigoso_possivel) r.push({ codigo: "perigoso", texto: "Se tiver produto perigoso (inflamável, tóxico ou corrosivo), não pode ir: exige transporte especializado." });
    if (it.observacao) r.push({ codigo: "obs:" + it.tipo, texto: it.observacao });
    return r;
  }

  /**
   * Avalia um item sozinho na Saveiro. Quatro resultados possíveis:
   *  compativel     cabe dentro dos limites avaliados
   *  ressalva       cabe, mas exige acomodação, fixação ou cuidados específicos
   *  avaliacao      faltam informações para decidir com segurança (vai para o Thiago)
   *  incompativel   passa dos limites técnicos ou legais
   * @returns {{nivel:string, motivos:string[], dica:string, pedido?:string, ressalvas:object[]}}
   */
  function avaliarItem(item, veiculo = new Veiculo()) {
    const v = veiculo, Lmax = v.comprimentoMaxCarga;
    const avaliacao = (motivo, pedido) => ({ nivel: "avaliacao", motivos: [motivo], dica: "O Thiago confirma pelo WhatsApp.", pedido, ressalvas: [] });
    // 1) Certamente pesado demais
    if (item.pesoMin > v.capacidadeKg) {
      return { nivel: "incompativel", motivos: [`pesa ${Math.round(item.peso)} kg, mais do que a Saveiro pode levar (${v.capacidadeKg} kg)`], dica: "Precisa de um veículo maior (caminhão).", ressalvas: [] };
    }
    // 2) Dados que faltam para decidir com segurança
    if (item.dados_insuficientes && !item.medidas_informadas) {
      return avaliacao("faltam as medidas para saber se cabe e quanto pesa", "Informe comprimento, largura e altura (e o peso, se souber).");
    }
    if (item.pede_confirmacao && !item.conteudo_confirmado) {
      return avaliacao("precisamos saber o que tem dentro: produto perigoso não pode ir na Saveiro", `Confirme: ${item.pede_confirmacao}`);
    }
    if (item.pesoMax > v.capacidadeKg) {
      return avaliacao(`o peso estimado (${Math.round(item.pesoMin)} a ${Math.round(item.pesoMax)} kg) pode passar do limite da Saveiro (${v.capacidadeKg} kg)`, "Informe o peso real do item.");
    }
    if (item.dados_insuficientes && !item.peso_informado && item.pesoMax >= LIMITES_MANUSEIO.muitoPesado) {
      return avaliacao(`pelo tamanho, pode pesar até ${Math.round(item.pesoMax)} kg e precisar de equipamento para carregar`, "Informe o peso real do item.");
    }
    const viagem = new Viagem(v);
    const pos = viagem.tentarAlocar(item);
    if (pos) {
      const ressalvas = ressalvasDaAlocacao(pos, v);
      return { nivel: ressalvas.length ? "ressalva" : "compativel", motivos: [], dica: "", ressalvas, posicao: pos };
    }
    // Não coube: descobre o porquê para dar uma resposta clara
    if (viagem.usaRack(item)) {
      const len = item.maiorMedida, outras = [item.comprimento, item.largura, item.altura].sort((a, b) => b - a).slice(1);
      const maxLen = v.comprimentoMaxSobreCabine;
      if (len > maxLen + EPS) return { nivel: "incompativel",
        motivos: [`tem ${m(len)} de comprimento; por cima da cabine o máximo é cerca de ${m(maxLen)} (a lei não deixa a carga passar da frente do carro nem de 60% do entre-eixos atrás do eixo traseiro)`],
        dica: `Se puder ser cortado em pedaços de até ${m(Math.floor(maxLen * 10) / 10)}, cabe. A barra inteira precisa de caminhão.`, ressalvas: [] };
      if (item.pesoMin <= v.capacidadeSobreCabineKg && item.pesoMax > v.capacidadeSobreCabineKg) {
        return avaliacao(`o peso estimado (até ${Math.round(item.pesoMax)} kg) pode passar do que dá para levar por cima da cabine (${v.capacidadeSobreCabineKg} kg)`, "Informe o peso real da peça.");
      }
      if (item.pesoMin > v.capacidadeSobreCabineKg) return { nivel: "incompativel", motivos: [`pesa ${Math.round(item.peso)} kg, mais do que dá para levar por cima da cabine (até ${v.capacidadeSobreCabineKg} kg)`], dica: "Se puder ser cortado em pedaços menores que a caçamba, ou dividido, fale com o Thiago.", ressalvas: [] };
      const [s1, s2] = outras, Wr = v.larguraSobreCabine, Hr = v.alturaMaxSobreCabine;
      if (!((s1 <= Wr + EPS && s2 <= Hr + EPS) || (s2 <= Wr + EPS && s1 <= Hr + EPS))) {
        const motivo = s2 > Hr + EPS ? `é alto demais para ir por cima da cabine (a lei permite até ${Math.round((Hr + 0.08) * 100)} cm sobre o teto, contando o rack)`
          : `tem ${m(s1)} de largura; por cima da cabine a carga pode ter até ${m(Wr)}, sem passar da largura da carroceria`;
        return { nivel: "incompativel", motivos: [motivo], dica: "Precisa de um veículo com carroceria maior.", ressalvas: [] };
      }
      return { nivel: "incompativel", motivos: ["não há como acomodá-lo por cima da cabine com segurança"], dica: "Fale com o Thiago para ver outra solução.", ressalvas: [] };
    }
    const or = item.orientacoes();
    const Hmax = viagem._alturaMax(item);
    const larguraPossivel = item.pode_apoiar_borda ? v.larguraMaxSobreBorda : v.largura;
    const compPossivel = (item.pode_ultrapassar_traseira || item.pode_apoiar_borda) ? Lmax : v.comprimento;
    const emPe = or.filter(([, , dz]) => dz <= Hmax + EPS);
    if (!emPe.length) {
      return { nivel: "incompativel", motivos: [`é alto demais (${m(Math.min(...or.map(o => o[2])))}; limite de ${m(Hmax)} a partir do piso da caçamba)`], dica: "Precisa de um veículo mais alto ou de carroceria aberta maior.", ressalvas: [] };
    }
    const largos = emPe.filter(([, dy]) => dy <= larguraPossivel + EPS);
    if (!largos.length) {
      const menor = Math.min(...emPe.map(([dx, dy]) => Math.min(dx, dy)));
      return { nivel: "incompativel", motivos: [menor > v.larguraExterna ? `tem ${m(menor)} de largura, mais que a própria Saveiro (${m(v.larguraExterna)}); a lei não permite carga mais larga que o veículo` : `tem ${m(menor)} de largura e não cabe na caçamba`], dica: "Precisa de um veículo com carroceria mais larga.", ressalvas: [] };
    }
    if (!largos.some(([dx]) => dx <= compPossivel + EPS)) {
      const menor = Math.min(...largos.map(([dx]) => dx));
      if (item.pode_ultrapassar_traseira || item.pode_apoiar_borda) {
        return { nivel: "incompativel",
          motivos: [`tem ${m(menor)} de comprimento; mesmo com a tampa aberta, o máximo na Saveiro é cerca de ${m(Lmax)} (lei: a carga não pode passar de 60% do entre-eixos atrás do eixo traseiro)`],
          dica: `Se puder ser cortado em pedaços de até ${m(Math.floor(Lmax * 10) / 10)}, cabe. Peça inteira maior precisa de caminhão.`, ressalvas: [] };
      }
      return { nivel: "incompativel", motivos: [`tem ${m(menor)} de comprimento e não pode passar da tampa`], dica: "Precisa de um veículo maior.", ressalvas: [] };
    }
    return { nivel: "incompativel", motivos: ["não há uma posição segura para ele na caçamba"], dica: "Fale com o Thiago para ver outra solução.", ressalvas: [] };
  }

  /* =====================================================================
     RESULTADO DE UMA VIAGEM
     ===================================================================== */
  class ResultadoSimulacao {
    constructor({ veiculo, alocados, sobras = [], numero = 1 }) {
      const v = veiculo;
      // Centraliza o feixe de peças do rack (peso equilibrado dos dois lados)
      const rack = alocados.filter(a => a.sobreCabine);
      if (rack.length) {
        const minY = Math.min(...rack.map(a => a.y)), maxY = Math.max(...rack.map(a => a.y + a.dy));
        const desloc = v.largura / 2 - (minY + maxY) / 2;
        alocados = alocados.map(a => a.sobreCabine ? { ...a, y: a.y + desloc } : a);
      }
      this.numero = numero;
      this.cabe = sobras.length === 0;
      this.alocados = alocados.map(a => ({
        id: a.item.id, tipo: a.item.tipo, grupo: a.item.grupo, nome: a.item.nome,
        posicao: { x: arred(a.x, 3), y: arred(a.y, 3), z: arred(a.z, 3) },
        dimensoes: { comprimento: arred(a.dx, 3), largura: arred(a.dy, 3), altura: arred(a.dz, 3) },
        orientacao: a.orientacao, zona: a.zona, peso: a.item.peso, pesoMin: a.item.pesoMin, pesoMax: a.item.pesoMax,
        confianca: a.item.confianca, empilhavel: empilhavelNaPosicao(a),
        passaDaTampa: a.sobreCabine ? 0 : arred(Math.max(0, a.x + a.dx - v.comprimento), 2),
        passaDaTraseira: arred(Math.max(0, a.x + a.dx - v.comprimento - v.recuoTampa), 2),
        sobreCabine: !!a.sobreCabine,
        ressalvas: ressalvasDaAlocacao(a, v)
      }));
      this.sobras = sobras.map(s => ({ id: s.item.id, tipo: s.item.tipo, nome: s.item.nome, motivo: s.motivo }));
      this.pesoTotal = arred(alocados.reduce((t, a) => t + a.item.peso, 0), 1);
      this.pesoMin = arred(alocados.reduce((t, a) => t + a.item.pesoMin, 0), 1);
      this.pesoMax = arred(alocados.reduce((t, a) => t + a.item.pesoMax, 0), 1);
      this.volumeItens = arred(alocados.reduce((t, a) => t + a.item.volume, 0), 3); // soma dos volumes (m³)
      this.capacidadeKg = v.capacidadeKg;
      this.taxaPeso = arred(this.pesoTotal / v.capacidadeKg, 3);
      this.nivel = this.alocados.some(a => a.ressalvas.length) ? "ressalva" : "compativel";
      this.distribuicao = medirDistribuicao(v, alocados);
      Object.assign(this, medirOcupacao(v, alocados.filter(a => !a.sobreCabine)));
      this.pesoSobreCabine = arred(alocados.filter(a => a.sobreCabine).reduce((t, a) => t + a.item.peso, 0), 1);
    }
    resumo() {
      const pct = x => (x * 100).toFixed(0) + "%";
      const l = [`Viagem ${this.numero}: ${this.alocados.length} itens, ${this.pesoTotal} kg (${pct(this.taxaPeso)} do peso) · ${this.nivel}`,
        `  Piso: ${pct(this.taxaPiso)} · Volume: ${pct(this.taxaVolume)} · Comprometido: ${pct(this.taxaVolumeComprometido)} · ${this.distribuicao.texto}`];
      for (const a of this.alocados) {
        const p = a.posicao, d = a.dimensoes;
        l.push(`  - ${a.nome.padEnd(30)} (x=${p.x.toFixed(2)}, y=${p.y.toFixed(2)}, z=${p.z.toFixed(2)}) ${d.comprimento}×${d.largura}×${d.altura} m · ${a.orientacao} · ${a.zona}`);
      }
      return l.join("\n");
    }
  }

  function medirDistribuicao(v, alocados) {
    const total = alocados.reduce((t, a) => t + a.item.peso, 0);
    if (!total) return { cgX: 0, cgY: 0, fracX: 0, desvioY: 0, ok: true, texto: "sem carga" };
    const cgX = alocados.reduce((t, a) => t + a.item.peso * (a.x + a.dx / 2), 0) / total;
    const cgY = alocados.reduce((t, a) => t + a.item.peso * (a.y + a.dy / 2), 0) / total;
    const fracX = cgX / v.comprimento, desvioY = (cgY - v.largura / 2) / v.largura;
    let texto = "Peso bem distribuído", ok = true;
    if (total < 60) { /* carga leve: distribuição não preocupa */ }
    else if (fracX > 0.72) { texto = "Peso mais concentrado na traseira"; ok = false; }
    else if (Math.abs(desvioY) > 0.15) { texto = `Peso mais concentrado do lado ${desvioY < 0 ? "esquerdo" : "direito"}`; ok = false; }
    return { cgX: arred(cgX), cgY: arred(cgY), fracX: arred(fracX, 3), desvioY: arred(desvioY, 3), ok, texto };
  }

  function medirOcupacao(v, alocados) {
    const L = v.comprimento, W = v.largura, Ht = v.alturaTotal, obs = v.obstaculos;
    const dentro = (p, x, y) => x > p.x && x < p.x + p.dx && y > p.y && y < p.y + p.dy;
    const noPiso = alocados.filter(p => p.z <= EPS);
    let piso = 0, totalPiso = 0;
    for (let x = 0.01; x < L; x += 0.02) for (let y = 0.01; y < W; y += 0.02) {
      if (obs.some(o => dentro(o, x, y))) continue;
      totalPiso++; if (noPiso.some(p => dentro(p, x, y))) piso++;
    }
    const bloqueadores = alocados.filter(p => !empilhavelNaPosicao(p));
    let ocup = 0, compr = 0, total = 0;
    for (let x = 0.02; x < L; x += 0.04) for (let y = 0.02; y < W; y += 0.04) {
      const colunas = alocados.filter(p => dentro(p, x, y));
      const obsTopo = obs.filter(o => dentro(o, x, y)).reduce((mx, o) => Math.max(mx, o.dz), 0);
      const bloqueio = bloqueadores.filter(p => dentro(p, x, y)).reduce((mn, p) => Math.min(mn, p.z + p.dz), Infinity);
      for (let z = 0.02; z < Ht; z += 0.04) {
        if (z < obsTopo) continue;
        total++;
        if (colunas.some(p => z > p.z && z < p.z + p.dz)) { ocup++; compr++; }
        else if (z >= bloqueio) compr++;
      }
    }
    return {
      taxaPiso: arred(totalPiso ? piso / totalPiso : 0, 3),
      taxaVolume: arred(total ? ocup / total : 0, 3),
      taxaVolumeComprometido: arred(total ? compr / total : 0, 3)
    };
  }

  /* =====================================================================
     PLANEJAMENTO
     ===================================================================== */
  const ORDENACOES = [
    (a, b) => (a.empilhavel - b.empilhavel) || (b.volume - a.volume) || (b.peso - a.peso),
    (a, b) => (a.empilhavel - b.empilhavel) || (b.maiorMedida - a.maiorMedida) || (b.volume - a.volume),
    (a, b) => (b.comprimento * b.largura - a.comprimento * a.largura) || (b.volume - a.volume),
    (a, b) => (b.volume - a.volume) || (b.peso - a.peso),
    (a, b) => (b.peso - a.peso) || (b.volume - a.volume)
  ];
  const ordenar = (itens, fn) => itens.map((it, i) => [it, i]).sort((A, B) => fn(A[0], B[0]) || A[1] - B[1]).map(x => x[0]);
  const assinatura = it => [it.comprimento, it.largura, it.altura, it.peso, it.pesoMin, it.pesoMax, it.dados_insuficientes, it.medidas_informadas, it.peso_informado, it.pede_confirmacao, it.conteudo_confirmado, it.empilhavel, it.pode_deitar, it.pode_apoiar_borda, it.pode_ultrapassar_traseira, it.pode_exceder_altura, it.vai_sobre_cabine, it.granel, it.apoio_minimo].join("|");

  function diagnosticarItem(item, veiculo = new Veiculo()) {
    const r = avaliarItem(item, veiculo);
    return r.nivel === "incompativel" ? r.motivos[0] : null;
  }

  /** Simula UMA viagem; o que não couber vai para "sobras". */
  function simularCarga(itens, veiculo = new Veiculo()) {
    const viagem = new Viagem(veiculo), sobras = [];
    for (const it of ordenar(itens, ORDENACOES[0])) {
      if (!viagem.tentarAlocar(it)) {
        const motivo = viagem.peso + it.peso > veiculo.capacidadeKg ? "passaria do peso máximo" : (diagnosticarItem(it, veiculo) || "sem espaço nesta viagem");
        sobras.push({ item: it, motivo });
      }
    }
    return new ResultadoSimulacao({ veiculo, alocados: viagem.alocados.concat(viagem.rack), sobras });
  }

  /** Distribui os itens no menor número de viagens encontrado. */
  function planejarViagens(itens, veiculo = new Veiculo()) {
    const naoCabem = [], aguardandoAvaliacao = [], possiveis = [], cache = new Map();
    for (const it of itens) {
      const k = assinatura(it);
      if (!cache.has(k)) cache.set(k, avaliarItem(it, veiculo));
      const av = cache.get(k);
      const info = { id: it.id, tipo: it.tipo, grupo: it.grupo, nome: it.nome, peso: it.peso, pesoMin: it.pesoMin, pesoMax: it.pesoMax, medidas: [it.comprimento, it.largura, it.altura], motivo: av.motivos[0], dica: av.dica, pedido: av.pedido };
      if (av.nivel === "incompativel") naoCabem.push(info);
      else if (av.nivel === "avaliacao") aguardandoAvaliacao.push(info); // não entra na simulação nem no preço automático
      else possiveis.push(it);
    }
    const pesoPossivel = possiveis.reduce((t, i) => t + i.peso, 0);
    const pesoMaxPossivel = possiveis.reduce((t, i) => t + i.pesoMax, 0);
    const minimo = possiveis.length ? Math.max(1, Math.ceil(pesoMaxPossivel / veiculo.capacidadeKg - EPS)) : 0;
    let melhor = [];
    for (let k = 0; k < ORDENACOES.length; k++) {
      const viagens = [];
      for (const it of ordenar(possiveis, ORDENACOES[k])) {
        if (viagens.some(v => v.tentarAlocar(it))) continue;
        const nova = new Viagem(veiculo);
        nova.tentarAlocar(it);
        viagens.push(nova);
      }
      if (k === 0 || viagens.length < melhor.length) melhor = viagens;
      if (melhor.length <= minimo) break;
    }
    const resultados = melhor.map((v, i) => new ResultadoSimulacao({ veiculo, alocados: v.alocados.concat(v.rack), numero: i + 1 }));

    // Ressalvas agrupadas: um aviso por tipo, com a lista de itens
    const mapa = new Map();
    for (const r of resultados) for (const a of r.alocados) for (const rs of a.ressalvas) {
      if (!mapa.has(rs.codigo)) mapa.set(rs.codigo, { codigo: rs.codigo, texto: TEXTO_GERAL[rs.codigo] || rs.texto, itens: new Set() });
      mapa.get(rs.codigo).itens.add(a.nome);
    }
    const ressalvas = [...mapa.values()].map(r => ({ codigo: r.codigo, texto: r.texto, itens: [...r.itens] }));
    const nivel = naoCabem.length ? "incompativel" : aguardandoAvaliacao.length ? "avaliacao" : (ressalvas.length ? "ressalva" : "compativel");
    return {
      veiculo: veiculo.nome, viagens: resultados, totalViagens: resultados.length, naoCabem, aguardandoAvaliacao, ressalvas, nivel,
      pesoTotal: arred(pesoPossivel, 1),
      pesoMin: arred(possiveis.reduce((t, i) => t + i.pesoMin, 0), 1),
      pesoMax: arred(pesoMaxPossivel, 1),
      pesoConfirmado: possiveis.length > 0 && possiveis.every(i => i.confianca.peso === "confirmado"),
      volumeItens: arred(possiveis.reduce((t, i) => t + i.volume, 0), 3),
      cabeEmUmaViagem: resultados.length <= 1 && naoCabem.length === 0 && aguardandoAvaliacao.length === 0
    };
  }

  /* =====================================================================
     ESTIMATIVA DE PESO
     Métodos:
      - "densidade": densidade do material × volume da peça × fator de preenchimento
        (forma "macico" = 1; "tubo" calcula a parede; "perfil" usa fator do perfil)
      - "aparente": peso médio por m³ do tipo de objeto (móveis, máquinas, peças)
      - "fixo": peso conhecido (só para os tamanhos do catálogo)
     O resultado vem com faixa (mín–máx) para não passar precisão que não existe.
     ===================================================================== */
  const MATERIAIS = {
    aco: { nome: "aço", densidade: 7850 }, inox: { nome: "aço inox", densidade: 7950 },
    aluminio: { nome: "alumínio", densidade: 2700 }, cobre: { nome: "cobre", densidade: 8960 },
    ferro_fundido: { nome: "ferro fundido", densidade: 7200 }, pvc: { nome: "PVC", densidade: 1400 },
    madeira: { nome: "madeira", densidade: 600 }, fibrocimento: { nome: "fibrocimento", densidade: 1600 },
    gesso: { nome: "gesso", densidade: 850 }, entulho: { nome: "entulho solto", densidade: 1500 },
    concreto: { nome: "concreto", densidade: 2400 }
  };

  function estimarPeso(modelo, dims) {
    const { comprimento: c, largura: l, altura: a } = dims;
    const volume = c * l * a;
    const est = modelo.estimativa || { metodo: "aparente" };
    let peso, inc = est.incerteza ?? 0.3, metodo = est.metodo;
    if (est.metodo === "densidade") {
      const dens = MATERIAIS[est.material].densidade;
      let fator = est.fator ?? 1;
      if (est.forma === "tubo") {
        const D = Math.min(l, a), t = Math.min(D / 2, Math.max(est.tMin || 0.001, (est.r || 0.05) * D));
        fator = (Math.PI / 4) * (1 - Math.pow((D - 2 * t) / D, 2));
      }
      peso = dens * volume * fator;
    } else {
      const refVol = modelo.comprimento * modelo.largura * modelo.altura;
      const dens = est.densidade ?? (modelo.peso / refVol);
      peso = dens * volume;
      metodo = "aparente";
    }
    if (dims.peso != null) { peso = dims.peso; inc = Math.min(inc, 0.15); metodo = "tamanho do catálogo"; }
    const arredKg = p => p < 10 ? Math.round(p * 10) / 10 : Math.round(p);
    return { peso: arredKg(peso), min: arredKg(peso * (1 - inc)), max: arredKg(peso * (1 + inc)), volume: arred(volume, 4), incerteza: inc, metodo };
  }

  /* =====================================================================
     CATÁLOGO
     Medidas médias de mercado (estimativas). c = comprimento, l = largura
     (ou diâmetro), a = altura (ou espessura), em metros; peso em kg.
     ===================================================================== */
  const D = (o) => Object.assign({ empilhavel: true, pode_deitar: false, pode_apoiar_borda: false, pode_ultrapassar_traseira: false, pode_exceder_altura: false, granel: false, personalizavel: false, medidas: "caixa" }, o);
  const ap = (incerteza = 0.35, densidade) => ({ metodo: "aparente", incerteza, densidade });
  const den = (material, forma = "macico", extra = {}) => ({ metodo: "densidade", material, forma, incerteza: 0.12, ...extra });
  const tam = (rotulo, comprimento, largura, altura, peso) => ({ rotulo, comprimento, largura, altura, peso });

  const CATALOGO = [
    /* ---------------- CIVIL ---------------- */
    D({ tipo: "geladeira", aba: "civil", categoria: "Eletrodomésticos", icone: "geladeira", nome: "Geladeira comum", dica: "até 1,60 m de altura", comprimento: 0.60, largura: 0.65, altura: 1.55, peso: 45, empilhavel: false }),
    D({ tipo: "geladeira_grande", aba: "civil", categoria: "Eletrodomésticos", icone: "geladeira", nome: "Geladeira duplex ou grande", dica: "mais alta: vai em pé, com cuidado extra", comprimento: 0.70, largura: 0.75, altura: 1.80, peso: 75, empilhavel: false, pode_exceder_altura: true }),
    D({ tipo: "fogao", aba: "civil", categoria: "Eletrodomésticos", icone: "fogao", nome: "Fogão", dica: "4 bocas", comprimento: 0.51, largura: 0.60, altura: 0.85, peso: 30, empilhavel: false }),
    D({ tipo: "maquina", aba: "civil", categoria: "Eletrodomésticos", icone: "maquina", nome: "Máquina de lavar", dica: "", comprimento: 0.60, largura: 0.65, altura: 1.00, peso: 40, empilhavel: false }),
    D({ tipo: "microondas", aba: "civil", categoria: "Eletrodomésticos", icone: "caixa", nome: "Micro-ondas", dica: "", comprimento: 0.50, largura: 0.40, altura: 0.30, peso: 12 }),
    D({ tipo: "tv", aba: "civil", categoria: "Eletrodomésticos", icone: "tv", nome: "Televisão", dica: "vai em pé", comprimento: 1.20, largura: 0.15, altura: 0.75, peso: 15, empilhavel: false, personalizavel: true, estimativa: ap(0.35),
      tamanhos: [tam("Até 50 polegadas", 1.20, 0.15, 0.75, 15), tam("55 a 65 polegadas, na caixa", 1.55, 0.18, 0.95, 25), tam("Até 32 polegadas", 0.80, 0.12, 0.50, 7)] }),

    D({ tipo: "sofa2", aba: "civil", categoria: "Móveis", icone: "sofa", nome: "Sofá de 2 lugares", dica: "", comprimento: 1.50, largura: 0.85, altura: 0.85, peso: 40, pode_deitar: true, personalizavel: true, estimativa: ap(0.35) }),
    D({ tipo: "sofa3", aba: "civil", categoria: "Móveis", icone: "sofa", nome: "Sofá de 3 lugares", dica: "pode ir com a tampa aberta", comprimento: 2.00, largura: 0.90, altura: 0.90, peso: 55, pode_deitar: true, pode_apoiar_borda: true, pode_ultrapassar_traseira: true, personalizavel: true, estimativa: ap(0.35) }),
    D({ tipo: "armario", aba: "civil", categoria: "Móveis", icone: "armario", nome: "Armário pequeno ou cômoda", dica: "até 1,20 m de altura", comprimento: 0.80, largura: 0.45, altura: 1.10, peso: 40, pode_deitar: true, personalizavel: true, estimativa: ap(0.35) }),
    D({ tipo: "guarda_roupa", aba: "civil", categoria: "Móveis", icone: "armario", nome: "Guarda-roupa desmontado", dica: "portas e painéis amarrados", comprimento: 2.00, largura: 0.55, altura: 0.30, peso: 70, pode_deitar: true, pode_ultrapassar_traseira: true, pode_exceder_altura: true, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "mesa", aba: "civil", categoria: "Móveis", icone: "mesa", nome: "Mesa", dica: "até 4 lugares", comprimento: 1.20, largura: 0.80, altura: 0.75, peso: 25, pode_deitar: true, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "cadeira", aba: "civil", categoria: "Móveis", icone: "cadeira", nome: "Cadeira", dica: "", comprimento: 0.45, largura: 0.50, altura: 0.90, peso: 4, pode_deitar: true }),

    D({ tipo: "colchao_solteiro", aba: "civil", categoria: "Camas e colchões", icone: "colchao", nome: "Colchão de solteiro", dica: "", comprimento: 1.88, largura: 0.88, altura: 0.20, peso: 15, pode_deitar: true, pode_apoiar_borda: true, pode_ultrapassar_traseira: true, pode_exceder_altura: true }),
    D({ tipo: "colchao_casal", aba: "civil", categoria: "Camas e colchões", icone: "colchao", nome: "Colchão de casal", dica: "", comprimento: 1.88, largura: 1.38, altura: 0.25, peso: 25, pode_deitar: true, pode_apoiar_borda: true, pode_ultrapassar_traseira: true, pode_exceder_altura: true }),
    D({ tipo: "box_solteiro", aba: "civil", categoria: "Camas e colchões", icone: "colchao", nome: "Base box de solteiro", dica: "", comprimento: 1.88, largura: 0.88, altura: 0.30, peso: 20, pode_deitar: true, pode_apoiar_borda: true, pode_ultrapassar_traseira: true, pode_exceder_altura: true }),
    D({ tipo: "box_casal", aba: "civil", categoria: "Camas e colchões", icone: "colchao", nome: "Base box de casal", dica: "", comprimento: 1.88, largura: 1.38, altura: 0.30, peso: 35, pode_deitar: true, pode_apoiar_borda: true, pode_ultrapassar_traseira: true, pode_exceder_altura: true }),

    D({ tipo: "caixa", aba: "civil", categoria: "Caixas e outros", icone: "caixa", nome: "Caixa ou sacola", dica: "tamanho de caixa de mudança", comprimento: 0.40, largura: 0.30, altura: 0.30, peso: 10, pode_deitar: true }),
    D({ tipo: "caixa_grande", aba: "civil", categoria: "Caixas e outros", icone: "caixa", nome: "Caixa grande ou mala", dica: "", comprimento: 0.60, largura: 0.40, altura: 0.40, peso: 15, pode_deitar: true }),
    D({ tipo: "bicicleta", aba: "civil", categoria: "Caixas e outros", icone: "bicicleta", nome: "Bicicleta", dica: "", comprimento: 1.70, largura: 0.60, altura: 1.00, peso: 15, empilhavel: false, pode_deitar: true }),
    D({ tipo: "moto", aba: "civil", categoria: "Caixas e outros", icone: "moto", nome: "Moto até 160 cc", dica: "vai em pé, amarrada, com a tampa aberta", comprimento: 2.00, largura: 0.75, altura: 1.10, peso: 130, empilhavel: false, pode_ultrapassar_traseira: true, observacao: "Moto sobe por rampa e vai em pé, amarrada com cordas nos ganchos da caçamba." }),
    D({ tipo: "outro_p", aba: "civil", categoria: "Caixas e outros", icone: "outro", nome: "Outro item pequeno", dica: "do tamanho de uma caixa", comprimento: 0.50, largura: 0.40, altura: 0.40, peso: 10, pode_deitar: true, personalizavel: true, estimativa: ap(0.5) }),
    D({ tipo: "outro_m", aba: "civil", categoria: "Caixas e outros", icone: "outro", nome: "Outro item médio", dica: "tipo poltrona ou rack", comprimento: 0.80, largura: 0.80, altura: 0.90, peso: 30, pode_deitar: true, personalizavel: true, estimativa: ap(0.5) }),
    D({ tipo: "outro_g", aba: "civil", categoria: "Caixas e outros", icone: "outro", nome: "Outro item grande", dica: "tipo estante", comprimento: 1.60, largura: 0.50, altura: 1.50, peso: 60, empilhavel: false, pode_deitar: true, personalizavel: true, estimativa: ap(0.5) }),

    /* ---------------- INDUSTRIAL ---------------- */
    // Tubos e canos (comprimento × diâmetro)
    D({ tipo: "tubo_pvc", aba: "industrial", categoria: "Tubos e canos", icone: "tubo", nome: "Cano de PVC", medidas: "tubo", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("pvc", "tubo", { tMin: 0.0018, r: 0.035, incerteza: 0.3 }),
      tamanhos: [tam("Ø 100 mm × 3 m", 3.0, 0.10, 0.10), tam("Ø 25 mm × 3 m", 3.0, 0.025, 0.025), tam("Ø 50 mm × 3 m", 3.0, 0.05, 0.05), tam("Ø 150 mm × 3 m", 3.0, 0.15, 0.15), tam("Ø 100 mm × 6 m · barra inteira", 6.0, 0.10, 0.10)] }),
    D({ tipo: "tubo_aco", aba: "industrial", categoria: "Tubos e canos", icone: "tubo", nome: "Tubo de aço galvanizado", medidas: "tubo", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "tubo", { tMin: 0.002, r: 0.055, incerteza: 0.3 }),
      tamanhos: [tam("Ø 2\" (60 mm) × 3 m", 3.0, 0.06, 0.06), tam("Ø 1\" (33 mm) × 3 m", 3.0, 0.033, 0.033), tam("Ø 4\" (114 mm) × 3 m", 3.0, 0.114, 0.114), tam("Ø 2\" × 6 m · barra inteira", 6.0, 0.06, 0.06)] }),
    D({ tipo: "tubo_inox", aba: "industrial", categoria: "Tubos e canos", icone: "tubo", nome: "Tubo de inox", medidas: "tubo", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("inox", "tubo", { tMin: 0.0012, r: 0.03, incerteza: 0.3 }),
      tamanhos: [tam("Ø 38 mm × 3 m", 3.0, 0.038, 0.038), tam("Ø 76 mm × 3 m", 3.0, 0.076, 0.076)] }),
    D({ tipo: "tubo_cobre", aba: "industrial", categoria: "Tubos e canos", icone: "tubo", nome: "Tubo de cobre", medidas: "tubo", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("cobre", "tubo", { tMin: 0.0008, r: 0.04, incerteza: 0.3 }),
      tamanhos: [tam("Ø 22 mm × 2,5 m", 2.5, 0.022, 0.022), tam("Ø 54 mm × 2,5 m", 2.5, 0.054, 0.054)] }),

    // Entulho e resíduos
    D({ tipo: "saco_entulho", aba: "industrial", categoria: "Entulho e construção", icone: "saco", nome: "Saco de entulho", dica: "saco de ráfia cheio", comprimento: 0.60, largura: 0.40, altura: 0.30, peso: 35, pode_deitar: true }),
    D({ tipo: "entulho_solto", aba: "industrial", categoria: "Entulho e construção", icone: "entulho", nome: "Entulho solto (a granel)", dica: "informe o tamanho do monte", medidas: "monte", comprimento: 1.0, largura: 0.5, altura: 0.4, peso: 300, granel: true, personalizavel: true, estimativa: den("entulho", "macico", { incerteza: 0.25 }),
      porcao: { comprimento: 0.5, largura: 0.5, altura: 0.4 },
      tamanhos: [tam("Monte de 0,2 m³ (1,0 × 0,5 × 0,4 m)", 1.0, 0.5, 0.4), tam("Monte de 0,5 m³ (1,25 × 1,0 × 0,4 m)", 1.25, 1.0, 0.4), tam("Monte de 1 m³ (2,5 × 1,0 × 0,4 m)", 2.5, 1.0, 0.4)] }),
    D({ tipo: "saco_cimento", aba: "industrial", categoria: "Entulho e construção", icone: "saco", nome: "Saco de cimento", dica: "50 kg (peso de fábrica)", comprimento: 0.60, largura: 0.40, altura: 0.12, peso: 50, peso_padrao: true, pode_deitar: true }),
    D({ tipo: "saco_areia", aba: "industrial", categoria: "Entulho e construção", icone: "saco", nome: "Saco de areia, brita ou argamassa", dica: "20 kg (peso de fábrica)", comprimento: 0.50, largura: 0.35, altura: 0.12, peso: 20, peso_padrao: true, pode_deitar: true }),
    D({ tipo: "bloco", aba: "industrial", categoria: "Entulho e construção", icone: "bloco", nome: "Bloco de concreto", dica: "39 × 19 × 14 cm", comprimento: 0.39, largura: 0.14, altura: 0.19, peso: 10, pode_deitar: true }),

    // Peças de inox
    D({ tipo: "inox_peca", aba: "industrial", categoria: "Peças de inox", icone: "inox", nome: "Peça de inox", dica: "escolha o tamanho", comprimento: 0.30, largura: 0.20, altura: 0.15, peso: 5, pode_deitar: true, personalizavel: true, estimativa: ap(0.6, 250),
      tamanhos: [tam("Pequena (até 30 cm)", 0.30, 0.20, 0.15, 5), tam("Média (até 60 cm)", 0.60, 0.40, 0.30, 20), tam("Grande (até 1,2 m)", 1.20, 0.60, 0.50, 60)] }),
    D({ tipo: "inox_bancada", aba: "industrial", categoria: "Peças de inox", icone: "inox", nome: "Pia ou bancada de inox", dica: "", comprimento: 1.20, largura: 0.55, altura: 0.20, peso: 15, pode_deitar: true, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "inox_mesa", aba: "industrial", categoria: "Peças de inox", icone: "mesa", nome: "Mesa industrial de inox", dica: "", comprimento: 1.50, largura: 0.70, altura: 0.90, peso: 45, pode_deitar: true, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "inox_coifa", aba: "industrial", categoria: "Peças de inox", icone: "inox", nome: "Coifa de inox", dica: "", comprimento: 1.00, largura: 0.80, altura: 0.50, peso: 25, empilhavel: false, pode_deitar: true, personalizavel: true, estimativa: ap(0.4) }),

    // Chapas e placas
    D({ tipo: "chapa_aco", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Chapa de aço", medidas: "chapa", pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05, personalizavel: true, estimativa: den("aco"),
      tamanhos: [tam("1,0 × 2,0 m · 2 mm", 2.0, 1.0, 0.002), tam("1,0 × 2,0 m · 3 mm", 2.0, 1.0, 0.003), tam("1,2 × 2,0 m · 1,5 mm", 2.0, 1.2, 0.0015), tam("1,2 × 3,0 m · 3 mm", 3.0, 1.2, 0.003)] }),
    D({ tipo: "chapa_inox", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Chapa de inox", medidas: "chapa", pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05, personalizavel: true, estimativa: den("inox"),
      tamanhos: [tam("1,0 × 2,0 m · 1,5 mm", 2.0, 1.0, 0.0015), tam("1,25 × 2,5 m · 2 mm", 2.5, 1.25, 0.002)] }),
    D({ tipo: "chapa_aluminio", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Chapa de alumínio", medidas: "chapa", pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05, personalizavel: true, estimativa: den("aluminio"),
      tamanhos: [tam("1,0 × 2,0 m · 2 mm", 2.0, 1.0, 0.002)] }),
    D({ tipo: "telha", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Telha de fibrocimento", dica: "2,44 × 1,10 m · 6 mm", comprimento: 2.44, largura: 1.10, altura: 0.006, peso: 18, pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05, observacao: "Telha de fibrocimento quebra fácil: vai deitada, bem apoiada e amarrada." }),
    D({ tipo: "compensado", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Chapa de madeira (compensado/MDF)", medidas: "chapa", pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05, personalizavel: true, estimativa: den("madeira"),
      tamanhos: [tam("1,22 × 2,44 m · 15 mm", 2.44, 1.22, 0.015), tam("1,60 × 2,20 m · 15 mm", 2.20, 1.60, 0.015), tam("1,83 × 2,75 m · 15 mm", 2.75, 1.83, 0.015)] }),
    D({ tipo: "drywall", aba: "industrial", categoria: "Chapas e placas", icone: "chapa", nome: "Placa de drywall", dica: "1,20 × 1,80 m", comprimento: 1.80, largura: 1.20, altura: 0.0125, peso: 15, pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.05 }),

    // Barris e tambores
    D({ tipo: "tambor_vazio", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Tambor de metal 200 L vazio", dica: "", comprimento: 0.59, largura: 0.59, altura: 0.88, peso: 18, pode_deitar: true }),
    D({ tipo: "tambor_cheio", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Tambor 200 L cheio", dica: "água ou óleo", comprimento: 0.59, largura: 0.59, altura: 0.88, peso: 200, empilhavel: false, pede_confirmacao: "o conteúdo não é inflamável, tóxico nem corrosivo (por exemplo: água ou óleo de cozinha)", observacao: "Vai em pé, tampado e amarrado." }),
    D({ tipo: "bombona_50", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Bombona plástica 50 L cheia", dica: "", comprimento: 0.38, largura: 0.38, altura: 0.60, peso: 55, empilhavel: false, pede_confirmacao: "o conteúdo não é inflamável, tóxico nem corrosivo (por exemplo: água ou óleo de cozinha)", observacao: "Vai em pé, tampado e amarrado." }),
    D({ tipo: "bombona_200_vazia", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Bombona plástica 200 L vazia", dica: "", comprimento: 0.58, largura: 0.58, altura: 0.93, peso: 9, pode_deitar: true }),
    D({ tipo: "ibc_vazio", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Contêiner IBC 1.000 L vazio", dica: "caixa d'água com grade", comprimento: 1.20, largura: 1.00, altura: 1.16, peso: 60 }),
    D({ tipo: "ibc_cheio", aba: "industrial", categoria: "Barris e tambores", icone: "tambor", nome: "Contêiner IBC 1.000 L cheio", dica: "", comprimento: 1.20, largura: 1.00, altura: 1.16, peso: 1060, empilhavel: false }),

    // Motores e máquinas
    D({ tipo: "motor_peq", aba: "industrial", categoria: "Motores", icone: "motor", nome: "Motor elétrico pequeno", dica: "até 5 cv", comprimento: 0.45, largura: 0.30, altura: 0.30, peso: 35, empilhavel: false }),
    D({ tipo: "motor_med", aba: "industrial", categoria: "Motores", icone: "motor", nome: "Motor elétrico médio", dica: "10 a 25 cv", comprimento: 0.80, largura: 0.45, altura: 0.50, peso: 150, empilhavel: false }),
    D({ tipo: "gerador", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Gerador a gasolina portátil", dica: "", comprimento: 0.70, largura: 0.55, altura: 0.55, peso: 80, empilhavel: false, observacao: "Vai em pé, com o tanque de combustível fechado." }),
    D({ tipo: "gerador_diesel", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Gerador a diesel 10 kVA", dica: "", comprimento: 1.10, largura: 0.65, altura: 0.85, peso: 220, empilhavel: false }),
    D({ tipo: "compressor", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Compressor de ar 100 L", dica: "", comprimento: 1.10, largura: 0.45, altura: 0.85, peso: 75, empilhavel: false }),
    D({ tipo: "betoneira", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Betoneira 400 L", dica: "", comprimento: 1.60, largura: 0.90, altura: 1.45, peso: 150, empilhavel: false }),
    D({ tipo: "solda", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Máquina de solda", dica: "", comprimento: 0.60, largura: 0.35, altura: 0.45, peso: 30, empilhavel: false }),
    D({ tipo: "torno", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Torno de bancada", dica: "", comprimento: 1.00, largura: 0.50, altura: 0.50, peso: 200, empilhavel: false }),
    D({ tipo: "maquina_custom", aba: "industrial", categoria: "Máquinas", icone: "motor", nome: "Outra máquina", dica: "informe as medidas", comprimento: 0.80, largura: 0.60, altura: 0.70, peso: 120, empilhavel: false, personalizavel: true, dados_insuficientes: true, estimativa: ap(0.6, 350) }),

    // Equipamentos industriais
    D({ tipo: "andaime", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "estrutura", nome: "Painel de andaime", dica: "1,0 × 1,5 m", comprimento: 1.50, largura: 1.00, altura: 0.05, peso: 15, pode_deitar: true, apoio_minimo: 0.1 }),
    D({ tipo: "escada", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "estrutura", nome: "Escada de alumínio", dica: "fechada, até 2,5 m", comprimento: 2.50, largura: 0.45, altura: 0.12, peso: 12, pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.1, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "bancada", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "mesa", nome: "Bancada de trabalho", dica: "", comprimento: 1.50, largura: 0.70, altura: 0.90, peso: 60, pode_deitar: true, personalizavel: true, estimativa: ap(0.4) }),
    D({ tipo: "palete", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "palete", nome: "Palete de madeira", dica: "1,20 × 1,00 m", comprimento: 1.20, largura: 1.00, altura: 0.15, peso: 25 }),
    D({ tipo: "carrinho", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "equip", nome: "Carrinho de mão", dica: "", comprimento: 1.40, largura: 0.60, altura: 0.60, peso: 15, pode_deitar: true }),
    D({ tipo: "caixa_ferramentas", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "caixa", nome: "Caixa de ferramentas grande", dica: "", comprimento: 0.70, largura: 0.35, altura: 0.35, peso: 25 }),
    D({ tipo: "estante_aco", aba: "industrial", categoria: "Equipamentos de obra e oficina", icone: "estrutura", nome: "Estante de aço desmontada", dica: "peças amarradas", comprimento: 2.00, largura: 0.40, altura: 0.15, peso: 35, pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.2 }),

    // Estruturas metálicas
    D({ tipo: "portao", aba: "industrial", categoria: "Estruturas metálicas", icone: "estrutura", nome: "Portão ou grade metálica", medidas: "chapa", dica: "deitado", comprimento: 2.00, largura: 1.00, altura: 0.05, peso: 50, pode_deitar: true, vai_sobre_cabine: true, apoio_minimo: 0.1, personalizavel: true, estimativa: ap(0.45),
      tamanhos: [tam("Portão 1,0 × 2,0 m", 2.0, 1.0, 0.05, 50), tam("Grade de janela 1,2 × 1,0 m", 1.2, 1.0, 0.04, 15), tam("Portão 1,2 × 2,5 m", 2.5, 1.2, 0.05, 75)] }),
    D({ tipo: "trelica", aba: "industrial", categoria: "Estruturas metálicas", icone: "estrutura", nome: "Treliça metálica", dica: "", comprimento: 2.40, largura: 0.30, altura: 0.30, peso: 40, pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: ap(0.45) }),

    // Bobinas, perfis e vigas
    D({ tipo: "carretel", aba: "industrial", categoria: "Bobinas e rolos", icone: "bobina", nome: "Carretel de cabo elétrico", dica: "", comprimento: 0.60, largura: 0.40, altura: 0.60, peso: 60, empilhavel: false, observacao: "Carretel pode rolar: vai calçado e amarrado." }),
    D({ tipo: "bobina_chapa", aba: "industrial", categoria: "Bobinas e rolos", icone: "bobina", nome: "Bobina de chapa pequena", dica: "", comprimento: 0.60, largura: 0.30, altura: 0.60, peso: 220, empilhavel: false, observacao: "Bobina pode rolar: vai calçada e amarrada." }),
    D({ tipo: "rolo_leve", aba: "industrial", categoria: "Bobinas e rolos", icone: "bobina", nome: "Rolo grande e leve", dica: "espuma, manta, lona ou tecido", medidas: "tubo", comprimento: 1.50, largura: 0.60, altura: 0.60, peso: 20, pode_deitar: true, pode_exceder_altura: true, personalizavel: true, estimativa: ap(0.6),
      tamanhos: [tam("Ø 60 cm × 1,5 m", 1.50, 0.60, 0.60), tam("Ø 40 cm × 1,2 m", 1.20, 0.40, 0.40), tam("Ø 80 cm × 2 m", 2.00, 0.80, 0.80)] }),
    D({ tipo: "viga_u", aba: "industrial", categoria: "Perfis e vigas", icone: "viga", nome: "Perfil U de aço", medidas: "perfil", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "perfil", { fator: 0.25, incerteza: 0.25 }),
      tamanhos: [tam("4\" × 3 m", 3.0, 0.10, 0.04), tam("4\" × 6 m · barra inteira", 6.0, 0.10, 0.04)] }),
    D({ tipo: "viga_i", aba: "industrial", categoria: "Perfis e vigas", icone: "viga", nome: "Viga I de aço", medidas: "perfil", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "perfil", { fator: 0.18, incerteza: 0.25 }),
      tamanhos: [tam("6\" × 3 m", 3.0, 0.085, 0.152), tam("6\" × 6 m · barra inteira", 6.0, 0.085, 0.152)] }),
    D({ tipo: "metalon", aba: "industrial", categoria: "Perfis e vigas", icone: "viga", nome: "Tubo metalon (quadrado)", medidas: "perfil", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "perfil", { fator: 0.16, incerteza: 0.3 }),
      tamanhos: [tam("30 × 30 mm × 3 m", 3.0, 0.03, 0.03), tam("50 × 50 mm × 3 m", 3.0, 0.05, 0.05), tam("30 × 30 mm × 6 m · barra inteira", 6.0, 0.03, 0.03)] }),
    D({ tipo: "cantoneira", aba: "industrial", categoria: "Perfis e vigas", icone: "viga", nome: "Cantoneira de aço", medidas: "perfil", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "perfil", { fator: 0.23, incerteza: 0.3 }),
      tamanhos: [tam("1\" × 3 m", 3.0, 0.0254, 0.0254), tam("2\" × 3 m", 3.0, 0.0508, 0.0508)] }),
    D({ tipo: "barra_redonda", aba: "industrial", categoria: "Perfis e vigas", icone: "viga", nome: "Barra redonda / eixo de aço", medidas: "tubo", pode_deitar: true, vai_sobre_cabine: true, personalizavel: true, estimativa: den("aco", "perfil", { fator: Math.PI / 4, incerteza: 0.1 }),
      tamanhos: [tam("Ø 50 mm × 1 m", 1.0, 0.05, 0.05), tam("Ø 25 mm × 2 m", 2.0, 0.025, 0.025)] }),

    // Peças mecânicas e componentes
    D({ tipo: "peca_peq", aba: "industrial", categoria: "Peças mecânicas", icone: "peca", nome: "Peça mecânica pequena", dica: "até 10 kg", comprimento: 0.30, largura: 0.20, altura: 0.20, peso: 8, pode_deitar: true }),
    D({ tipo: "engrenagem", aba: "industrial", categoria: "Peças mecânicas", icone: "peca", nome: "Engrenagem ou polia", dica: "", comprimento: 0.50, largura: 0.50, altura: 0.15, peso: 40, pode_deitar: true, personalizavel: true, estimativa: den("aco", "macico", { fator: 0.45, incerteza: 0.4 }) }),
    D({ tipo: "caixa_pecas", aba: "industrial", categoria: "Peças mecânicas", icone: "caixa", nome: "Caixa de peças diversas", dica: "", comprimento: 0.50, largura: 0.35, altura: 0.30, peso: 25, pode_deitar: false }),
    D({ tipo: "peca_custom", aba: "industrial", categoria: "Peças mecânicas", icone: "peca", nome: "Outra peça industrial", dica: "informe as medidas", comprimento: 0.60, largura: 0.40, altura: 0.40, peso: 40, pode_deitar: true, personalizavel: true, dados_insuficientes: true, estimativa: ap(0.6, 400) }),

    // Bebidas e mercadorias (comércio, eventos)
    D({ tipo: "engradado", aba: "industrial", categoria: "Bebidas e mercadorias", icone: "caixa", nome: "Engradado de bebidas", dica: "24 garrafas de vidro", comprimento: 0.46, largura: 0.32, altura: 0.31, peso: 26 }),
    D({ tipo: "fardo_bebida", aba: "industrial", categoria: "Bebidas e mercadorias", icone: "caixa", nome: "Fardo de cerveja ou refrigerante", dica: "latas ou long neck", comprimento: 0.40, largura: 0.27, altura: 0.25, peso: 8 }),
    D({ tipo: "fardo_agua", aba: "industrial", categoria: "Bebidas e mercadorias", icone: "caixa", nome: "Fardo de água", dica: "6 garrafas de 1,5 L", comprimento: 0.28, largura: 0.19, altura: 0.32, peso: 9.5 }),
    D({ tipo: "caixa_mercadoria", aba: "industrial", categoria: "Bebidas e mercadorias", icone: "caixa", nome: "Caixa de mercadoria", dica: "informe o tamanho", comprimento: 0.60, largura: 0.40, altura: 0.40, peso: 15, pode_deitar: true, personalizavel: true, estimativa: ap(0.5) })
  ];

  // Itens definidos só por tamanhos: o primeiro tamanho vira o padrão
  for (const it of CATALOGO) {
    if (it.comprimento == null && it.tamanhos) Object.assign(it, { comprimento: it.tamanhos[0].comprimento, largura: it.tamanhos[0].largura, altura: it.tamanhos[0].altura });
    if (it.peso == null) it.peso = it.tamanhos?.[0]?.peso ?? estimarPeso(it, { comprimento: it.comprimento, largura: it.largura, altura: it.altura }).peso;
  }

  const ROTULOS_MEDIDAS = {
    caixa: ["Comprimento", "Largura", "Altura"],
    tubo: ["Comprimento", "Diâmetro"],
    chapa: ["Comprimento", "Largura", "Espessura"],
    perfil: ["Comprimento", "Largura", "Altura"],
    monte: ["Comprimento do monte", "Largura do monte", "Altura do monte"]
  };

  /**
   * Cria itens de carga.
   * Aceita { tipo: quantidade } ou uma lista de entradas:
   *   [{ tipo, qtd, comprimento?, largura?, altura?, peso?, rotulo?, grupo?,
   *      medidasInformadas?, pesoInformado?, confirmado? }]
   * Material a granel é dividido em porções para poder ir em mais de uma viagem.
   */
  function criarItens(selecao, catalogo = CATALOGO) {
    const entradas = Array.isArray(selecao) ? selecao : Object.entries(selecao).map(([tipo, qtd]) => ({ tipo, qtd }));
    const itens = [];
    for (const e of entradas) {
      const modelo = catalogo.find(c => c.tipo === e.tipo);
      if (!modelo) throw new Error(`Tipo desconhecido no catálogo: ${e.tipo}`);
      const c = e.comprimento ?? modelo.comprimento, l = e.largura ?? modelo.largura, a = e.altura ?? modelo.altura;
      const padrao = c === modelo.comprimento && l === modelo.largura && a === modelo.altura;
      const pesoInformado = !!e.pesoInformado;
      // Faixa estreita só quando o peso é conhecido (item fixo do catálogo ou tamanho com peso definido);
      // itens estimados (genéricos, medidas informadas) mantêm a incerteza do seu tipo.
      const pesoReferencia = e.peso ?? (padrao && !modelo.estimativa ? modelo.peso : undefined);
      const est = estimarPeso(modelo, { comprimento: c, largura: l, altura: a, peso: pesoReferencia });
      const peso = e.peso ?? (padrao ? modelo.peso : est.peso);
      const exato = pesoInformado || modelo.peso_padrao;
      const pesoMin = exato ? peso : (e.pesoMin ?? Math.min(peso, est.min));
      const pesoMax = exato ? peso : (e.pesoMax ?? Math.max(peso, est.max));
      const origem = { peso_informado: pesoInformado, medidas_informadas: !!e.medidasInformadas, conteudo_confirmado: !!e.confirmado };
      const nome = e.rotulo ? `${modelo.nome} (${e.rotulo})` : modelo.nome;
      const grupo = e.grupo || e.uid || e.tipo;
      const base = { ...modelo, tipo: modelo.tipo, grupo, nome };
      for (let i = 1; i <= (e.qtd || 1); i++) {
        if (modelo.granel && modelo.porcao) {
          const p = modelo.porcao, volTotal = c * l * a, volP = p.comprimento * p.largura * p.altura;
          const n = Math.max(1, Math.ceil(volTotal / volP - 1e-9));
          for (let k = 1; k <= n; k++) itens.push(new ItemCarga({ ...base, ...p, ...origem, peso: peso / n, pesoMin: pesoMin / n, pesoMax: pesoMax / n, id: `${grupo}-${i}-${k}`, nome: `${modelo.nome} (parte ${k} de ${n})` }));
        } else {
          itens.push(new ItemCarga({ ...base, ...origem, comprimento: c, largura: l, altura: a, peso, pesoMin, pesoMax, id: `${grupo}-${i}` }));
        }
      }
    }
    return itens;
  }

  return {
    Veiculo, ItemCarga, Viagem, ResultadoSimulacao, FONTES, MATERIAIS, CATALOGO, ROTULOS_MEDIDAS,
    simularCarga, planejarViagens, avaliarItem, diagnosticarItem, estimarPeso, criarItens
  };
});
