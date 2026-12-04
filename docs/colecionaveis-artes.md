# Artes dos colecionáveis do personagem

Guia para quem desenha e para quem cadastra itens em **Console › Colecionáveis**. O backend confere o
formato no envio e recusa o que estiver fora dele.

## Formatos aceitos

| Encaixe | Formato | Tamanho (px) |
| --- | --- | --- |
| Skin, Cabeça, Rosto, Pescoço, Efeito | Prancheta do personagem | 956×1080 ou 1912×2160 |
| Fundo do palco | Prancheta do personagem | 956×1080 ou 1912×2160 |
| Tema do card | Faixa 8:1 | 1600×200 ou 3200×400 |

- PNG com transparência ou SVG, até 200 KB.
- SVG sem script, animação, `foreignObject` nem URL externa (só referências internas `#id`).

## Peças do personagem (prancheta)

A arte usa a prancheta inteira, com o personagem padrão como referência de posição. Deixe o fundo
transparente: a miniatura da loja recorta a peça pelos pixels visíveis. Ajustes finos de posição e
escala ficam no console, no botão de ajuste ao lado do envio.

## Tema do card (faixa 8:1)

O mesmo tema aparece em formatos muito diferentes: linha do placar (bem larga), miniatura da loja,
card do provador e placa do Hall (mais altos). Por isso:

- A arte é desenhada **alinhada à direita**. Em caixas mais estreitas que 8:1, o corte acontece do lado
  esquerdo.
- Coloque a cena e os enfeites no **terço direito** da faixa. O lado esquerdo recebe nome, nível e
  pontos do aluno: deixe-o liso, num degradê escuro.
- A aplicação põe um véu escuro na esquerda por cima da arte, para o texto claro ficar legível mesmo
  quando o corte esconde o degradê. Não é preciso escurecer a arte além disso.
- Molduras com enfeites nos cantos não funcionam nesse formato (foram testadas e retiradas em
  novembro de 2026).

Temas salvos antes da faixa podem ter a prancheta 956×1080. O console mostra esses itens com o selo
**Arte fora do formato**; envie a faixa no lugar para o tema não aparecer cortado.

## Temas de cor

Além das artes, o tema do card tem cinco cores prontas, sem arte: Clássico, Ouro, Noite, Rosa e Azul.
Elas continuam disponíveis e servem para itens simples ou baratos.

## Bucket

A miniatura das peças lê os pixels da arte no navegador e depende da regra de CORS do bucket com `GET`
liberado para o domínio do frontend. Ver `docs/deploy-homologacao-gratuita.md`.
