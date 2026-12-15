# De onde vieram os valores dos presets

Pesquisa feita em dezembro de 2026. Configurações exatas de artistas quase nunca são
publicadas. O que existe são entrevistas de engenheiros de gravação e o manual do fabricante
do Auto-Tune (Antares). Abaixo, para cada preset, separo o que **tem fonte** do que é
**estimativa minha**.

> **Observação sobre o "Retune speed":** no Auto-Tune da Antares ele é medido em
> milissegundos e "controla quão rápido a correção é aplicada" (0 = efeito robótico; a Antares
> recomenda algo entre 10 e 50, ou 20 e acima com Humanize, para soar natural). O VozTune usa a
> mesma ideia e a mesma escala em ms, mas o algoritmo não é o da Antares. Por isso, o mesmo
> número soa parecido, não idêntico.

| Preset | Selo | O que tem fonte | Fonte |
|---|---|---|---|
| Natural | Com fonte | Retune lento + Humanize alto para correção natural | Guias e FAQ da Antares |
| T-Pain | Com fonte | Retune **0** = "efeito Auto-Tune" | Manual da Antares; MusicRadar; Cipher Magazine |
| Lil Uzi Vert | Parte com fonte | Retune começava em **20**; a pedido dele passou para **5 a 12** (usei 8). Auto-Tune é sempre o 1º plugin; voz alta e na frente | Engenheira Kesha Lee, Sound On Sound ("Inside Track: Lil Uzi Vert") |
| Future | Parte com fonte | Retune abaixo de **~15** "começa a soar robótico" (usei 10). Grava ouvindo Auto-Tune + **delay de 1/4** + reverb | Engenheiro Seth Firkins: Complex, Paste Magazine, Red Bull Music Academy |
| Kanye West (808s) | Parte com fonte | O efeito "heartbreak" é **distorção + oitava + Auto-Tune** (a quantidade de cada um é estimativa) | Rolling Stone, "The Raw, Rushed Making of 808s & Heartbreak" |
| Travis Scott | Estimativa | Nenhum engenheiro publicou. Os guias concordam em: retune rápido (0–15) no tom da batida, reverb de 2,5–4 s, delay de 1/4 | Blogs/guias (VocalPresets, Onloopin): não oficiais |
| Don Toliver | Estimativa | Nenhum engenheiro publicou. Relato de turnê: reverb do álbum + eco curto + eco longo. Guias: reverb 2–3 s, delay baixo de 1/8 pontuada | Blogs/guias: não oficiais |
| Young Thug | Estimativa | O engenheiro Alex Tumay fala de usar vários Auto-Tunes e regulagens diferentes por artista, sem números. Guias divergem (0 a 30), então usei 20 | Palestra de Alex Tumay na Red Bull Music Academy |

**Tudo o que não está na coluna "O que tem fonte" é estimativa minha.** Isso inclui EQ,
distorção, dobras, quantidade de eco e de reverb e formant.

## O que mudou em relação à versão anterior

- **Lil Uzi Vert:** retune de 0 para **8** (faixa 5–12 da entrevista); menos reverb (20% → 14%)
  e eco (16% → 12%), porque a engenheira descreve a voz bem na frente.
- **Future:** retune de 0 para **10** (abaixo de 15, segundo Firkins). O delay de 1/4 já estava
  de acordo com a fonte.
- **Kanye (808s):** nova **camada de voz uma oitava abaixo** (45%) e mais distorção (12% → 32%),
  seguindo a descrição do "heartbreak".
- **Travis Scott:** delay de 1/8 pontuada para **1/4** (18%), reverb de 3,8 s para 3,5 s, dentro
  do que os guias sugerem.
- **Don Toliver:** reverb de 3,6 s para 2,8 s e eco mais baixo (30% → 18%, 1/8 pontuada), seguindo
  os guias (sem fonte oficial).
- **Young Thug:** retune de 35 para 20 e Humanize de 45% para 30%.
- **T-Pain** e **Natural:** sem mudanças; já batiam com as fontes.

## Links

- Antares, guia de afinação: https://antarestech.com/community/pitch-correction-the-complete-guide-to-tuning-vocals
- Antares, FAQ: https://help.antarestech.com/hc/en-us/articles/42855736822932-AutoTune-FAQ
- MusicRadar, o efeito T-Pain: https://www.musicradar.com/computermusic/the-t-pain-auto-tune-effect-explained-once-and-for-all-246132
- Cipher Magazine, The Age of Auto-Tune: https://ciphermagazine.wordpress.com/2010/12/20/the-age-of-auto-tune/
- Sound On Sound, Inside Track: Lil Uzi Vert: https://www.soundonsound.com/techniques/inside-track-lil-uzi-vert
- Complex, The T-Pain Effect (Seth Firkins): https://www.complex.com/music/a/kyle-kramer/the-t-pain-efffect-how-auto-tune-ruined-music-and-saved-hip-hop
- Paste, Finding Your Voice Through Auto-Tune: https://www.pastemagazine.com/music/scene-report/finding-your-voice-through-auto-tune
- Red Bull Music Academy, Seth Firkins: https://daily.redbullmusicacademy.com/2017/08/seth-firkins-interview/
- Rolling Stone, Making of 808s & Heartbreak: https://www.rollingstone.com/music/music-features/making-of-808s-heartbreak-759011/
- Red Bull Music Academy, Alex Tumay: https://www.redbullmusicacademy.com/lectures/alex-tumay-lecture/
- VocalPresets, Travis Scott: https://vocalpresets.com/blog/travis-scott-vocal-chain
- Onloopin, Travis Scott: https://onloopin.com/blog/how-to-sound-like-travis-scott
- VocalPresets, Don Toliver: https://vocalpresets.com/blog/don-toliver-vocal-chain

**Limitação:** as páginas da Sound On Sound, Complex, Rolling Stone e Red Bull estavam fora da
rede liberada no ambiente onde fiz a pesquisa. As citações vieram dos trechos dessas páginas
retornados pela ferramenta de busca, não da leitura da página inteira.
