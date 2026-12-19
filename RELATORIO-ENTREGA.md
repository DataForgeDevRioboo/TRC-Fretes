# Relatório de entrega — TRC Fretes v7

Data: 19/12/2026. Base: v6 (última versão entregue). Trabalho feito em cima do projeto existente, sem recomeçar do zero.

Legenda usada neste relatório:
**[IMPLEMENTADO]** está no código · **[TESTADO]** foi conferido por teste automático que rodou e passou ·
**[RECOMENDAÇÃO]** não foi feito, é sugestão · **[PRECISA DE VOCÊ]** decisão comercial ou medida real que só você/Thiago podem confirmar.

---

## 1. Diagnóstico inicial (v6)

O que já funcionava e foi preservado: fluxo em 4 passos, busca de endereço com número obrigatório e apto opcional,
rota pelo mapa (base → retirada → entrega → base), cálculo de carga 3D com caixas de roda, rack sobre a cabine,
tampa aberta só para itens grandes, viagens extras automáticas, cobrança por item/peso, explicação da conta,
mensagem para o WhatsApp, Pix com QR Code, abas Civil/Industrial e medidas personalizadas.
Antes de mexer, a v6 passava em 18/18 testes do cálculo e 52/52 verificações no navegador.

## 2. Problemas encontrados

| # | Problema | Gravidade |
|---|---|---|
| 1 | O limite de 715 kg era conferido pelo peso **médio** estimado. Uma carga estimada em 700 kg (podendo pesar 800) era aprovada. | Alta (segurança) |
| 2 | Não existia o nível "precisa de avaliação". Máquina genérica sem medidas e tambor cheio de conteúdo desconhecido eram aprovados automaticamente. | Alta (segurança) |
| 3 | Pesos estimados apareciam como números exatos ("57 kg"), sem dizer que eram estimativa. | Média (confiança) |
| 4 | Volume dos itens não aparecia separado do espaço ocupado e do peso. | Média |
| 5 | O preço só aparecia no último passo. | Média (experiência) |
| 6 | Sem busca no catálogo: com 82 itens em duas abas, era preciso rolar muito. | Média |
| 7 | No celular o desenho da Saveiro exigia rolar para o lado. | Média |
| 8 | Painel de medidas sem foco preso, campos com erro sem `aria-invalid`, alguns textos cinza com contraste baixo. | Média (acessibilidade) |
| 9 | Ao recarregar a página, o cliente perdia tudo o que tinha preenchido. | Baixa |
| 10 | Visual com muitos cartões e cantos arredondados, com cara de modelo pronto. | Média (identidade) |
| 11 | Galeria com 4 fotos, sem ampliar. | Baixa |
| 12 | Todo o código (CSS + JS) dentro do `index.html` (1.523 linhas), difícil de manter. | Baixa |

## 3. Funcionalidades melhoradas

**Motor de carga (`carga.js`)** — [IMPLEMENTADO] [TESTADO]
- 4 níveis: Cabe · Cabe com cuidados · Precisa de avaliação · Não cabe.
- Peso de cada item com faixa (mínimo, provável, máximo). O limite de 715 kg e o do rack são conferidos pelo **máximo**.
- "Não cabe" só quando nem o menor peso possível cabe; se a faixa cruza o limite, vira "avaliação".
- Item "a avaliar" não é desenhado na Saveiro nem entra no preço (o sistema nunca mostra como acomodado o que não validou).
- Pedidos de confirmação: tambor 200 L e bombona cheios só entram depois de o cliente confirmar que o conteúdo não é inflamável, tóxico nem corrosivo.
- Máquina e peça "outra" exigem medidas; sem peso e com estimativa alta, vão para avaliação.
- Catálogo revisado (82 itens, categorias sem repetição) e itens das novas fotos: guarda-roupa desmontado, rolo grande e leve, engradado, fardos de bebida e água, caixa de mercadoria, TV em tamanhos.
- Saco de cimento (50 kg) e de areia/argamassa (20 kg) usam o peso de fábrica, marcado como confirmado.

**Experiência (`app.js`)** — [IMPLEMENTADO] [TESTADO]
- Busca nas duas abas ao mesmo tempo, sem acento e sem diferença de maiúscula; sem resultado, oferece itens genéricos com medidas.
- Preço ao vivo no passo 2 (no simulador e na barra de baixo), com "a partir de" quando há item a avaliar.
- Números separados: itens, peso (com faixa), espaço usado (%) e volume (m³), viagens. Barra de peso pelo pior caso.
- Painel de medidas: aceita metros, "cm" e "mm"; mostra medidas, volume, peso com origem (informado / de fábrica / estimativa) e o nível, **antes** de adicionar. Campo de peso opcional.
- Resultado: "Orçamento estimado", "Valor parcial" (com itens a avaliar) ou "Precisa de avaliação" (só itens a avaliar, sem preço). Pix só aparece quando o valor está fechado.
- Mensagem do WhatsApp lista os itens a avaliar e diz se o valor é parcial.
- Rascunho: o orçamento fica salvo no aparelho por até 3 dias, com "Começar de novo".
- Simulador: botões "Saveiro inteira" e "Caçamba de perto" (no celular abre de perto, sem rolagem lateral, sem distorcer a escala).
- Cuidados do transporte recolhíveis no celular, para não empurrar a lista.

**Identidade visual (`estilo.css`)** — [IMPLEMENTADO]
- Letras Barlow / Barlow Condensed (as mesmas de placas e sinalização), hospedadas no próprio site.
- Cores: asfalto, verde e amarelo de sinalização; faixa tracejada como marcação de pista no topo e no rodapé.
- Lista em linhas com divisórias finas, no lugar de cartões; sem degradês decorativos, sem sombras fortes, sem emoji como ícone.

**Galeria** — [IMPLEMENTADO] [TESTADO]
- As 3 fotos antigas foram removidas; a foto da moto foi mantida sem alteração (mesmo arquivo, mesmo checksum).
- 8 fotos novas, só com corte e compressão: sem mudar o conteúdo. Dois cortes por privacidade: o rosto do motorista na foto do guarda-roupa e uma placa de rua com número na foto do sofá.
- Legendas só descrevem o que aparece na foto (sem datas, clientes ou endereços inventados).
- Ampliar ao tocar, setas ‹ ›, teclado (← → Esc), arrastar no celular, contador "3 de 9"; miniaturas leves (560×700) e foto grande até 1600 px carregada só ao abrir.

**Acessibilidade** — [IMPLEMENTADO] [TESTADO]
- Link "Ir direto para o orçamento", foco no título a cada passo, foco preso e devolvido no painel e no visualizador de fotos.
- `aria-invalid` e mensagem ligada ao campo com erro; anúncio para leitor de tela a cada item adicionado/removido.
- Abas com setas do teclado; níveis sempre com símbolo + texto (✓ ! ? ✕), nunca só cor.
- Contraste AA conferido automaticamente nos textos da tela inicial; alvos de toque com pelo menos 24 px nos passos 1, 2 e 4.

## 4. Melhorias adicionais

- Código separado em `index.html`, `estilo.css` e `app.js`, com versão na URL (`?v=7`) para o navegador não misturar arquivos velhos e novos.
- Corrigido um defeito herdado: em algumas situações a barra "Próximo" não sumia enquanto se digitava o endereço e podia cobrir as sugestões.
- Nomes longos de itens quebram linha em vez de serem cortados em telas de 360 px.

## 5. Testes executados

| Conjunto | Como | Resultado |
|---|---|---|
| Cálculo de carga | `node --test carga.test.js` (29 testes, incluindo os 10 cenários de aceitação no motor) | **29/29 passaram** |
| Navegador | Chrome real via Playwright, rede simulada (endereços, rota, mapa e bibliotecas falsos e fixos) — script `aceite7.py` | **116/116 passaram** |
| — cenários de aceitação | os 10 cenários pedidos, com cliques na tela | 44/44 |
| — navegação | endereços, número/S/N, busca, abas, teclado, remoção, zoom, painel, rascunho | 24/24 |
| — galeria | 9 fotos, moto preservada, ampliar, setas, Esc, arrastar no celular | 15/15 |
| — telas 360, 390, 768 e 1366 px | rolagem lateral, sobreposição, texto cortado, alvos de toque, erros de JS (passos 1, 2 e 4) | 28/28 |
| — acessibilidade | contraste (tela inicial), rótulos dos campos, link de pular | 4/4 |

O teste de navegador roda no meu ambiente (precisa do Chrome automatizado e da rede simulada) e não vai no pacote; o teste do cálculo (`carga.test.js`) vai.
| Preço | `CONFIG` e `calcularPreco` comparados com a v6 | **idênticos** (nenhum valor comercial mudou) |

Os 10 cenários: residencial pequeno; geladeira duplex (R$ 30 por unidade, sem cobrança dobrada); mudança parcial;
industrial com canos e chapa no rack e tampa fechada; medidas personalizadas com peso informado; cano de 6 m
(nunca aprovado sem condição); cimento 10 × 50 kg (500 kg confirmados); rolos leves (espaço maior que peso);
1.000 kg (2 viagens com km extra no preço); informação insuficiente (tambor cheio e máquina sem peso → avaliação, fora do preço, Pix suspenso, depois resolvido pela confirmação).

## 6. Resultados

Tudo o que está marcado [TESTADO] passou na última execução. Nenhuma verificação foi marcada como aprovada sem rodar.
Durante os testes apareceram e foram corrigidos: barras de peso/espaço sem preenchimento, proporção irregular das miniaturas,
foto de capa esticada no celular, barra "Próximo" que não sumia ao digitar, troca de foto por arrasto que não funcionava, nome de item cortado em 360 px.

## 7. Limitações técnicas

- **Não testado com a rede real**: buscas de endereço (Photon), rotas (OSRM) e mapa (CARTO) foram simulados. Precisam de uma conferência no ar depois de publicar.
- **Não testado em celulares físicos nem com leitor de tela real** (TalkBack/VoiceOver): só emulação do Chrome e verificação dos atributos de acessibilidade.
- **Pix**: o código é validado (formato e CRC), mas não foi pago num app de banco.
- **WhatsApp**: o texto da mensagem foi conferido; a abertura do app não.
- O peso dos itens é estimativa por tipo e tamanho; a faixa reduz, mas não elimina, a diferença para o peso real.
- O serviço público de rotas (OSRM) não tem garantia de funcionamento; se cair, o passo 1 mostra erro e pede para tentar de novo.
- A conferência do peso pelo máximo da faixa é mais conservadora que na v6: em cargas no limite pode sugerir uma viagem a mais.

## 8. Pendências de validação humana

**[PRECISA DE VOCÊ] — decisões comerciais (não alterei nenhum valor):**
1. Cobrança por item (pequeno R$ 2, médio R$ 5, grande R$ 10) — sugestão minha da versão anterior, ainda não aprovada.
2. Peso: 100 kg inclusos e R$ 0,15/kg acima — sugestão, ainda não aprovada.
3. Acréscimo da geladeira duplex R$ 30 por unidade — sugestão, ainda não aprovada.
4. Itens "a avaliar" ficam fora do preço e o Pix só aparece com valor fechado — escolhi assim por segurança; confirme se o Thiago prefere outro jeito.
5. Peso conferido pelo máximo da faixa (pode gerar viagem extra no limite) — confirme se está de acordo.

**[PRECISA DE VOCÊ] — medidas reais (com trena / com o Thiago):**
6. Caçamba 1,71 × 1,24 m, vão entre caixas de roda 1,00 m, borda 0,56 m.
7. Rack: largura 1,25 m, carga máxima 100 kg, altura das barras 0,85 m (estimativas).
8. Vigência da Res. CONTRAN 955/2022 para balanço traseiro e carga no teto.
9. Nome do recebedor do Pix (`CONFIG.pixNome`) igual ao do CNPJ.

## 9. Recomendações futuras [RECOMENDAÇÃO]

- Conferir o site publicado num celular Android simples e num iPhone, com dados móveis.
- Restringir a chave do mapa CARTO ao domínio do site no painel da CARTO.
- Pedir ao Thiago o peso real de 5 a 10 fretes para calibrar as estimativas.
- Painel simples para o Thiago mudar preços sem editar código.
- Guardar os pedidos enviados (hoje só vão pelo WhatsApp) para histórico e estatística.
- Mais fotos reais conforme novos fretes, sempre sem rosto e sem placa legível.
