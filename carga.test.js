// Testes do módulo de carga. Rodar com:  node --test carga.test.js
const test = require("node:test");
const assert = require("node:assert/strict");
const { Veiculo, ItemCarga, simularCarga, planejarViagens, avaliarItem, estimarPeso, criarItens, CATALOGO } = require("./carga.js");

const saveiro = new Veiculo();
const EPS = 1e-6;

/** Confere regras físicas em qualquer viagem: limites, colisão (inclusive com as caixas de roda), coluna bloqueada, peso. */
function conferirViagem(r, v = saveiro) {
  const rack = r.alocados.filter(x => x.sobreCabine);
  for (const p of rack) {
    assert.ok(p.posicao.x >= v.xFrenteVeiculo - 0.01, `${p.nome} passa da frente do carro`);
    assert.ok(p.posicao.x + p.dimensoes.comprimento <= v.comprimentoMaxCarga + 0.01, `${p.nome} passa do limite traseiro`);
    assert.ok(p.posicao.z + p.dimensoes.altura <= v.alturaMaxSobreCabine + 0.001, `${p.nome} passa de 50 cm sobre o teto`);
  }
  assert.ok(r.pesoSobreCabine <= v.capacidadeSobreCabineKg + EPS, "peso acima do limite do rack");
  const a = r.alocados.filter(x => !x.sobreCabine).map(x => ({ ...x.posicao, dx: x.dimensoes.comprimento, dy: x.dimensoes.largura, dz: x.dimensoes.altura, nome: x.nome, emp: x.empilhavel, zona: x.zona }));
  const rodas = v.obstaculos.map(o => ({ ...o, nome: "caixa de roda", emp: true }));
  assert.ok(r.pesoTotal <= v.capacidadeKg + EPS, "peso acima da capacidade");
  for (const p of a) {
    assert.ok(p.z + p.dz <= v.alturaMaxComRessalva + 0.01, `${p.nome} passa da altura máxima`);
    assert.ok(p.x >= -EPS && p.x + p.dx <= v.comprimentoMaxCarga + 0.01, `${p.nome} passa do limite legal de comprimento`);
    if (p.zona !== "apoiado na borda") assert.ok(p.y >= -EPS && p.y + p.dy <= v.largura + 0.01, `${p.nome} fora da largura`);
    if (p.zona !== "passando da tampa" && p.zona !== "apoiado na borda") assert.ok(p.x + p.dx <= v.comprimento + 0.01, `${p.nome} passou da tampa sem permissão`);
  }
  const todos = a.concat(rodas);
  for (let i = 0; i < a.length; i++) for (let j = 0; j < todos.length; j++) {
    if (i === j) continue;
    const p = a[i], q = todos[j];
    const ix = Math.min(p.x + p.dx, q.x + q.dx) - Math.max(p.x, q.x);
    const iy = Math.min(p.y + p.dy, q.y + q.dy) - Math.max(p.y, q.y);
    const iz = Math.min(p.z + p.dz, q.z + q.dz) - Math.max(p.z, q.z);
    assert.ok(!(ix > 0.001 && iy > 0.001 && iz > 0.001), `${p.nome} colide com ${q.nome}`);
    if (j < a.length && ix > 0.001 && iy > 0.001 && !p.emp) assert.ok(q.z < p.z + p.dz - 0.001, `${q.nome} está em cima de ${p.nome} (não-empilhável)`);
  }
}

test("cenário pedido: fogão + armário + colchão de casal + caixas pequenas", () => {
  const plano = planejarViagens(criarItens({ fogao: 1, armario: 1, colchao_casal: 1, caixa: 6 }));
  console.log("\n=== Fogão + armário + colchão de casal + 6 caixas ===");
  plano.viagens.forEach(v => console.log(v.resumo()));
  // O colchão (1,88 m) não cabe deitado na caçamba: vai de pé (como nas fotos do Thiago) ou passando da tampa.
  assert.equal(plano.totalViagens, 1);
  assert.equal(plano.naoCabem.length, 0);
  assert.equal(plano.nivel, "ressalva");
  assert.ok(plano.ressalvas.some(r => r.codigo === "tampa" || r.codigo === "altura"));
  plano.viagens.forEach(v => conferirViagem(v));
});

test("nada é colocado em cima das caixas de roda de forma inválida", () => {
  // Palete de 1,20 × 1,00 m: só cabe no piso entre as caixas de roda (vão de 1,00 m)
  const r = simularCarga(criarItens({ palete: 2 }));
  conferirViagem(r);
  assert.equal(r.alocados.length, 2);
});

test("evita falso positivo: a área cabe, mas as medidas não encaixam lado a lado", () => {
  const peca = { nome: "Rack 90x90", comprimento: 0.90, largura: 0.90, altura: 0.70, peso: 30, empilhavel: false };
  const itens = [new ItemCarga(peca), new ItemCarga(peca)];
  assert.ok(itens.reduce((t, i) => t + i.volume, 0) < 1.71 * 1.24 * 0.56, "pelo volume, caberia");
  const r = simularCarga(itens);
  assert.equal(r.cabe, false);
  assert.equal(planejarViagens(itens).totalViagens, 2);
});

test("respeita o peso máximo de 715 kg", () => {
  const plano = planejarViagens(criarItens({ saco_cimento: 16 })); // 800 kg
  assert.equal(plano.totalViagens, 2);
  plano.viagens.forEach(v => { assert.ok(v.pesoTotal <= 715); conferirViagem(v); });
});

test("geladeira duplex é aceita com ressalva (não é incompatível)", () => {
  const av = avaliarItem(criarItens({ geladeira_grande: 1 })[0]);
  assert.equal(av.nivel, "ressalva");
  assert.ok(av.ressalvas.some(r => r.codigo === "altura"));
});

test("canos e chapas compridos vão por cima da cabine com a tampa fechada", () => {
  const plano = planejarViagens(criarItens([{ tipo: "tubo_pvc", qtd: 4 }, { tipo: "chapa_aco", qtd: 2 }]));
  assert.equal(plano.totalViagens, 1);
  const v = plano.viagens[0];
  assert.ok(v.alocados.every(a => a.sobreCabine), "todos no rack");
  assert.ok(v.alocados.every(a => a.passaDaTampa === 0), "tampa fechada");
  assert.ok(plano.ressalvas.some(r => r.codigo === "cabine"));
  assert.ok(!plano.ressalvas.some(r => r.codigo === "tampa"));
  conferirViagem(v);
});

test("peça comprida: até ~5,2 m vai por cima da cabine; barra de 6 m é incompatível", () => {
  const Lmax = saveiro.comprimentoMaxSobreCabine;
  assert.ok(Lmax > 5 && Lmax < 5.5, `limite calculado ${Lmax}`);
  const cinco = avaliarItem(criarItens([{ tipo: "tubo_pvc", qtd: 1, comprimento: 5, largura: 0.1, altura: 0.1 }])[0]);
  assert.equal(cinco.nivel, "ressalva");
  assert.ok(cinco.ressalvas.some(r => r.codigo === "traseira"), "5 m passa um pouco da traseira");
  const seis = avaliarItem(criarItens([{ tipo: "tubo_pvc", qtd: 1, comprimento: 6, largura: 0.1, altura: 0.1 }])[0]);
  assert.equal(seis.nivel, "incompativel");
  assert.match(seis.motivos[0], /frente do carro/);
  assert.match(seis.dica, /cortado/);
});

test("rack respeita o peso máximo por cima da cabine", () => {
  const plano = planejarViagens(criarItens([{ tipo: "chapa_aco", qtd: 4, comprimento: 3.0, largura: 1.2, altura: 0.003 }])); // 4 × 85 kg
  assert.ok(plano.totalViagens >= 4);
  plano.viagens.forEach(v => conferirViagem(v));
});

test("com canos por cima, o que vai na caçamba fica abaixo da linha do rack", () => {
  const plano = planejarViagens(criarItens([{ tipo: "tubo_pvc", qtd: 2 }, { tipo: "geladeira", qtd: 1 }]));
  assert.equal(plano.totalViagens, 2, "geladeira em pé bateria nos canos");
  const leve = planejarViagens(criarItens([{ tipo: "tubo_pvc", qtd: 2 }, { tipo: "caixa", qtd: 6 }]));
  assert.equal(leve.totalViagens, 1, "caixas baixas cabem embaixo dos canos");
});

test("moto vai com a tampa aberta (item grande que passa da caçamba)", () => {
  const av = avaliarItem(criarItens({ moto: 1 })[0]);
  assert.equal(av.nivel, "ressalva");
  assert.ok(av.ressalvas.some(r => r.codigo === "tampa"));
});

test("item que não pode passar da tampa não é aceito só porque é comprido", () => {
  const av = avaliarItem(new ItemCarga({ nome: "Armário longo", comprimento: 1.9, largura: 0.5, altura: 1.2, peso: 50, empilhavel: false }));
  assert.equal(av.nivel, "incompativel");
});

test("carga mais larga que o veículo é incompatível (limite legal)", () => {
  const av = avaliarItem(criarItens([{ tipo: "compensado", qtd: 1, comprimento: 2.2, largura: 1.83, altura: 0.015 }])[0]);
  assert.equal(av.nivel, "incompativel");
  assert.match(av.motivos[0], /largura/);
});

test("entulho a granel é dividido em porções e não passa da borda", () => {
  const itens = criarItens([{ tipo: "entulho_solto", qtd: 1, comprimento: 2.5, largura: 1.0, altura: 0.4 }]); // 1 m³ ≈ 1.500 kg
  const plano = planejarViagens(itens);
  assert.ok(plano.totalViagens >= 3);
  plano.viagens.forEach(v => {
    conferirViagem(v);
    v.alocados.forEach(a => assert.ok(a.posicao.z + a.dimensoes.altura <= saveiro.alturaBorda + 1e-6));
  });
});

test("estimativa de peso por densidade e faixa de incerteza", () => {
  const chapa = CATALOGO.find(c => c.tipo === "chapa_aco");
  const e = estimarPeso(chapa, { comprimento: 2.0, largura: 1.0, altura: 0.003 });
  assert.ok(Math.abs(e.peso - 47) <= 1, `chapa 2×1 m 3 mm ≈ 47 kg, veio ${e.peso}`);
  assert.ok(e.min < e.peso && e.max > e.peso);
  const tubo = CATALOGO.find(c => c.tipo === "tubo_aco");
  const t = estimarPeso(tubo, { comprimento: 6, largura: 0.114, altura: 0.114 });
  assert.ok(t.peso > 70 && t.peso < 130, `tubo 4" × 6 m ≈ 96 kg, veio ${t.peso}`);
});

test("indicadores de distribuição de peso", () => {
  const r = simularCarga(criarItens({ motor_med: 1 }));
  assert.ok(r.distribuicao.texto.length > 0);
  assert.ok(r.distribuicao.fracX < 0.5, "itens pesados vão perto da cabine");
});

test("mudança média se divide em viagens sem quebrar regras", () => {
  const plano = planejarViagens(criarItens({ geladeira: 1, fogao: 1, maquina: 1, sofa2: 1, mesa: 1, cadeira: 4, colchao_casal: 1, box_casal: 1, caixa: 15, tv: 1 }));
  assert.ok(plano.totalViagens >= 2);
  plano.viagens.forEach(v => conferirViagem(v));
  assert.equal(plano.viagens.reduce((n, v) => n + v.alocados.length, 0), 27);
});

test("todos os itens do catálogo são avaliados sem erro", () => {
  for (const m of CATALOGO) {
    const it = criarItens([{ tipo: m.tipo, qtd: 1 }]);
    assert.ok(["compativel", "ressalva", "avaliacao", "incompativel"].includes(avaliarItem(it[0]).nivel), m.tipo);
  }
});

test("é rápido o bastante para recalcular a cada clique", () => {
  const t0 = Date.now();
  planejarViagens(criarItens({ geladeira: 1, fogao: 1, maquina: 1, sofa2: 1, mesa: 1, cadeira: 6, colchao_casal: 2, armario: 2, caixa: 20, tubo_pvc: 10, chapa_aco: 3, moto: 1 }));
  const ms = Date.now() - t0;
  console.log(`\nTempo para 48 itens: ${ms} ms`);
  assert.ok(ms < 2000);
});

/* =====================================================================
   TESTES DE ACEITAÇÃO — 10 cenários pedidos na revisão final
   ===================================================================== */
const pesoOk = p => p.viagens.every(v => v.pesoMax <= saveiro.capacidadeKg + 1e-6);

test("aceitação 1 — pequeno frete residencial", () => {
  const p = planejarViagens(criarItens({ fogao: 1, microondas: 1, caixa: 5 }));
  assert.equal(p.totalViagens, 1); assert.equal(p.nivel, "compativel");
  assert.ok(p.pesoMin < p.pesoTotal && p.pesoTotal < p.pesoMax, "peso vem com faixa");
  p.viagens.forEach(v => conferirViagem(v));
});

test("aceitação 2 — geladeira duplex: aceita com cuidados, nunca incompatível", () => {
  const p = planejarViagens(criarItens({ geladeira_grande: 1 }));
  assert.equal(p.totalViagens, 1); assert.equal(p.naoCabem.length, 0); assert.equal(p.nivel, "ressalva");
});

test("aceitação 3 — mudança parcial com vários móveis", () => {
  const p = planejarViagens(criarItens({ sofa2: 1, armario: 1, mesa: 1, cadeira: 4, guarda_roupa: 1, colchao_casal: 1, caixa: 10 }));
  assert.ok(p.totalViagens >= 1 && p.naoCabem.length === 0 && pesoOk(p));
  p.viagens.forEach(v => conferirViagem(v));
});

test("aceitação 4 — materiais industriais variados", () => {
  const p = planejarViagens(criarItens({ motor_peq: 1, saco_cimento: 4, caixa_ferramentas: 1, inox_bancada: 1, tambor_vazio: 2 }));
  assert.equal(p.naoCabem.length, 0); assert.ok(pesoOk(p));
  p.viagens.forEach(v => conferirViagem(v));
});

test("aceitação 5 — objeto com medidas personalizadas recalcula peso e volume", () => {
  const [a] = criarItens([{ tipo: "chapa_aco", qtd: 1, comprimento: 2.0, largura: 1.0, altura: 0.003, medidasInformadas: true }]);
  const [b] = criarItens([{ tipo: "chapa_aco", qtd: 1, comprimento: 2.0, largura: 1.0, altura: 0.006, medidasInformadas: true }]);
  assert.ok(Math.abs(b.peso - 2 * a.peso) < 1, "dobrar a espessura dobra o peso");
  assert.equal(a.confianca.medidas, "confirmado"); assert.equal(a.confianca.peso, "estimativa");
  const [c] = criarItens([{ tipo: "chapa_aco", qtd: 1, comprimento: 2.0, largura: 1.0, altura: 0.003, peso: 50, pesoInformado: true }]);
  assert.equal(c.pesoMin, 50); assert.equal(c.pesoMax, 50); assert.equal(c.confianca.peso, "confirmado");
});

test("aceitação 6 — canos e objetos compridos", () => {
  const p = planejarViagens(criarItens([{ tipo: "tubo_pvc", qtd: 4 }, { tipo: "tubo_pvc", qtd: 1, comprimento: 6, largura: 0.1, altura: 0.1 }]));
  assert.ok(p.viagens[0].alocados.every(a => a.sobreCabine), "3 m vai por cima da cabine");
  assert.equal(p.naoCabem.length, 1, "barra de 6 m não é aprovada");
});

test("aceitação 7 — carga pequena e muito pesada", () => {
  const p = planejarViagens(criarItens({ saco_cimento: 20 })); // 1.000 kg em pouco volume
  assert.equal(p.totalViagens, 2); assert.ok(pesoOk(p));
  assert.ok(p.viagens[0].taxaVolume < 0.25, "volume baixo");
  assert.ok(p.viagens[0].taxaPeso > 0.9, "peso alto");
});

test("aceitação 8 — carga volumosa e leve", () => {
  const p = planejarViagens(criarItens({ rolo_leve: 4, colchao_solteiro: 2 }));
  assert.ok(p.viagens.every(v => v.taxaPeso < 0.3), "peso baixo");
  assert.ok(p.totalViagens >= 2, "o espaço é o limite, não o peso");
});

test("aceitação 9 — carga que passa da capacidade", () => {
  const p = planejarViagens(criarItens({ ibc_cheio: 1, gerador_diesel: 4 }));
  assert.equal(p.naoCabem.length, 1, "IBC cheio (1.060 kg) é incompatível");
  assert.ok(p.totalViagens >= 2 && pesoOk(p), "4 geradores de 220 kg vão em mais de uma viagem");
});

test("aceitação 10 — informações insuficientes vão para avaliação e ficam fora da simulação", () => {
  const p = planejarViagens(criarItens({ maquina_custom: 1, tambor_cheio: 1, fogao: 1 }));
  assert.equal(p.aguardandoAvaliacao.length, 2);
  assert.equal(p.nivel, "avaliacao");
  assert.ok(p.viagens.every(v => v.alocados.every(a => !["maquina_custom", "tambor_cheio"].includes(a.tipo))), "não aparecem como acomodados");
  const ok = planejarViagens(criarItens([{ tipo: "tambor_cheio", qtd: 1, confirmado: true }]));
  assert.equal(ok.aguardandoAvaliacao.length, 0, "confirmado o conteúdo, segue normal");
});

test("peso confere pelo limite superior da faixa (nunca passa de 715 kg no pior caso)", () => {
  const p = planejarViagens(criarItens({ geladeira: 4, fogao: 4, maquina: 4, motor_med: 2 }));
  assert.ok(pesoOk(p));
  const exatos = planejarViagens(criarItens({ saco_cimento: 14 }));
  assert.equal(exatos.totalViagens, 1, "peso de fábrica conhecido: 700 kg cabem em 1 viagem");
});
