# TRC Fretes — orçamento com simulador de carga (v7)

## Arquivos
- `index.html` — a página (4 passos: endereços, carga, dia, orçamento) e a galeria de fotos.
- `estilo.css` — identidade visual (cores, letras, espaçamentos).
- `app.js` — telas, preço, WhatsApp, Pix, galeria e rascunho. **`CONFIG` no topo = valores do negócio.**
- `carga.js` — cálculo de carga (3D bin packing), compatibilidade em 4 níveis, estimativa de peso com faixa, catálogo.
- `simulador.js` — desenho da Saveiro vista de cima e ícones dos itens.
- `foto-*.webp` — fotos reais dos fretes (cada uma em tamanho grande e miniatura `-mini`).
- `foto-moto.webp` — foto da moto, mantida igual à versão anterior.
- Letras Barlow e Barlow Condensed (licença livre SIL OFL) vão embutidas no `estilo.css`, com a licença no topo. Sem serviço externo.
- `carga.test.js` — 29 testes do cálculo. Rodar com `node --test carga.test.js`.
- `manifest.json`, `sw.js`, ícones — app instalável.

Publicação: todos os arquivos ficam na raiz (sem pastas), para enviar pelo GitHub no celular. Troque os arquivos do repositório por estes. Apague do repositório `foto-geladeira.webp`,
`foto-box-fogao.webp` e `foto-mudanca.webp` (não são mais usadas). `index-antigo.html` não foi mexido.

## Quatro níveis de compatibilidade
| Nível | Quando | O que o sistema faz |
|---|---|---|
| ✓ **Cabe** | Peso, medidas e encaixe confirmados dentro dos limites | Desenha na Saveiro e entra no preço |
| ! **Cabe com cuidados** | Passa da tampa, vai no rack, de pé, por cima da caçamba, pesado, material solto | Desenha, entra no preço e lista os cuidados |
| ? **Precisa de avaliação** | Falta informação para garantir a segurança (máquina sem medidas, tambor cheio sem dizer o conteúdo, peso que pode passar do limite) | **Não desenha e não entra no preço.** Pede a informação; o pedido vai ao Thiago marcado como "avaliar" e o Pix fica para depois |
| ✕ **Não cabe** | Mais pesado que 715 kg mesmo no menor peso possível, mais largo/alto/comprido que o limite | Explica o motivo e sugere a solução; fora do preço |

Regra de segurança: o limite de peso é conferido pelo **maior** peso possível de cada item (faixa da estimativa),
não pela média. O preço continua usando o peso médio.

## Confiabilidade dos dados
- **✓ confirmado**: peso de fábrica (saco de cimento 50 kg, saco de areia 20 kg), peso ou medidas digitados pelo cliente, valores da tabela de preço.
- **≈ estimativa**: peso calculado pela densidade do material ou pelo peso médio do tipo de objeto. Aparece com "≈" e com a faixa (ex.: entre 25 e 35 kg).
- **? avaliação**: dado que falta. Muda o comportamento (item fica fora do desenho e do preço).

## Origem de cada medida da Saveiro (carga.js → FONTES)
| Parâmetro | Valor | Origem |
|---|---|---|
| Comprimento / largura / entre-eixos | 4,474 / 1,713 / 2,753 m | Oficial (ficha Trendline 1.6 CS 2020) |
| Carga útil | 715 kg | Oficial (ficha técnica) |
| Caçamba 1,71 × 1,24 m, vão entre caixas de roda 1,00 m, borda 0,56 m | — | Referência enviada — **confirmar com trena** |
| Altura de carga 1,60 m (1,90 m para itens altos com ressalva) | — | Regra do negócio |
| Caixas de roda, balanço traseiro 0,86 m, largura sobre a borda 1,65 m | — | **Estimativas** |
| Rack sobre a cabine: 1,25 m de largura, 100 kg, barras a 0,85 m do piso | — | **Estimativas — confirmar com o Thiago** |
| Carga sobre o teto até 50 cm e sem passar da frente do carro | peça de até ≈ 5,2 m | Res. CONTRAN 955/2022, arts. 3º e 7º |
| Balanço traseiro com carga ≤ 60% do entre-eixos | ≈ 2,55 m a partir da cabine | Res. CONTRAN 955/2022, art. 7º (confirmar vigência) |

## Como o preço é calculado (seção "Como calculamos o seu preço" no site)
1. Caminho: km (base → retirada → entrega → base, + 2 × trajeto por viagem extra) × R$ 5,27 (mínimo R$ 80).
2. Itens por tamanho: pequeno R$ 2, médio R$ 5, grande R$ 10 (entulho solto paga só pelo peso).
3. Peso: 100 kg inclusos; acima disso, R$ 0,15 por kg.
4. Cuidados extras (geladeira duplex R$ 30 por unidade), ajudantes (R$ 100 cada).
5. Soma arredondada para cima. Itens "a avaliar" e "não cabe" ficam fora da conta.

Os valores dos itens, do peso e da duplex são **sugestões ainda não aprovadas**: ajuste em `CONFIG` no `app.js`.

## Onde mudar as regras
- Preço, Pix, WhatsApp, acréscimos por item: `CONFIG` no `app.js`.
- Medidas da Saveiro e limites: classe `Veiculo` em `carga.js`.
- Itens, medidas, pesos, tamanhos, perguntas de confirmação: `CATALOGO` em `carga.js`. Densidades: `MATERIAIS`.
- Fotos da galeria: lista `<ul id="fotos">` no `index.html` (miniatura `-mini` 560×700 + foto grande até 1600 px).

## Rascunho
O orçamento em andamento fica salvo **só no aparelho do cliente** por até 3 dias (endereços, itens, opções).
Ao voltar, aparece "Continuamos de onde você parou" com o botão "Começar de novo". Nada é enviado a servidor.
