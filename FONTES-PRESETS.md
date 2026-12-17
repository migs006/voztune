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
| Future | Parte com fonte | Retune abaixo de **~15** "começa a soar robótico" (usei 10). Grava ouvindo Auto-Tune + **delay de 1/4** + reverb. Reverb: D-Verb padrão do Pro Tools, sala comum, **mix 12–15%**, pre-delay **12 ms** | Engenheiro Seth Firkins: Complex, Paste Magazine, Red Bull Music Academy, Sound On Sound ("Inside Track: Future 'Draco'") |
| Kanye West (808s) | Parte com fonte | Medido no acapella oficial de "Heartless": afinação travada (69% do tempo a menos de 10 cents da nota), troca de nota em ~30 ms (= retune **20** no VozTune), **sem voz uma oitava abaixo** (−45 dB em f/2), quase sem reverb e **sem eco** (cai 40 dB em 0,5 s no fim da música), timbre escuro (−24 dB em 3–6 kHz em relação a 200–400 Hz), estéreo um pouco aberto (lado 11 dB abaixo do centro). Tom: Si bemol menor | Análise do áudio (acapella enviado pelo usuário); Wikipedia "Heartless" |
| Travis Scott | Parcial | Nenhum engenheiro publicou. Medição do acapella de STARGAZING (abaixo) confirma retune 0. Delay de 1/4 vem dos guias. Reverb grande (3,5 s, 26%) mantido por preferência de quem usa o app | Medição própria + blogs/guias (VocalPresets, Onloopin): não oficiais |
| Don Toliver | Estimativa | Nenhum engenheiro publicou. Relato de turnê: reverb do álbum + eco curto + eco longo. Guias: delay baixo de 1/8 pontuada (e reverb de 2–3 s, sem fonte) | Blogs/guias: não oficiais |
| Young Thug | Estimativa | O engenheiro Alex Tumay fala de usar vários Auto-Tunes e regulagens diferentes por artista, sem números. Guias divergem (0 a 30), então usei 20 | Palestra de Alex Tumay na Red Bull Music Academy |

**Tudo o que não está na coluna "O que tem fonte" é estimativa minha.** Isso inclui EQ,
distorção, dobras, quantidade de eco e de reverb e formant.

## Kanye West (808s): refeito a partir do acapella de "Heartless" (dezembro de 2026)

Não existe configuração publicada para "Heartless" (só posts de fórum e blogs de presets). Então
os valores vieram da medição do acapella oficial:

| Medida no acapella | Valor | No preset |
|---|---|---|
| Voz a menos de 10 cents da nota | 69% do tempo | Retune rápido, Humanize 0 |
| Tempo de troca de nota (10–90%) | ~30 ms | Retune **20** (no VozTune dá 30 ms) |
| Energia uma oitava abaixo (f/2) | −45 dB (= ruído) | Oitava −1 desligada (era 45%) |
| Queda do som no fim da música | 40 dB em 0,5 s, sem repetições | Reverb 4%, curto; eco desligado |
| Timbre (3–6 kHz vs 200–400 Hz) | −24 dB (escuro) | Agudos cortados em 10 kHz, Air −2 |
| Lado/centro do estéreo | −11 dB | Dobra 30%, largura 80% |
| Notas mais usadas | Si bemol menor | (o tom é escolhido no editor) |

Distorção (12%) e o detune da dobra continuam sendo estimativa minha.

## Imogen Heap (Hide and Seek) e Kanye West (final de Runaway)

*Hide and Seek* foi feita só com a voz dela passando por um **harmonizador** da DigiTech (linha
Vocalist), controlado por um teclado: o aparelho cria cópias da voz em cada nota do acorde, com
timbre robótico. O **Harmonizador** do VozTune faz o mesmo: cada voz é uma cópia da sua voz (grãos
PSOLA centrados nos pulsos da voz, formantes preservados), com uma desafinação fixa pequena (4 a 7
cents) para soar como pessoas diferentes.

O preset usa o modo **Teclado**, que é como a música foi feita: você segura até 4 notas no teclado do
coro e cada voz vai exatamente para uma delas (trazida por oitavas para perto da sua voz). A harmonia
vem das mãos, não da melodia, então o acorde pode mudar enquanto você segura a mesma nota cantando.
Os modos Terça, Acorde e Coral montam o acorde pela escala a partir da nota cantada: são mais
práticos (não precisam de teclado), mas o mesmo tom cantado sempre dá o mesmo acorde, e numa escala
cromática todos os acordes saem maiores.

Ele substituiu o talkbox (preset "24K Magic"), que foi retirado. O talkbox igualava o volume do
sintetizador ao da voz devagar (~0,3 s); no começo de uma nota nova o som podia sair até ~9 dB alto
demais ou baixo demais. O harmonizador usa a própria voz, então o volume já sai certo, e um
limitador suave segura os picos de quando várias vozes coincidem.

| Preset | O que tem fonte | Fonte |
|---|---|---|
| Imogen Heap (Hide and Seek) | Harmonizador DigiTech controlado por teclado, voz como único som (modelo exato não confirmado). Retune 0 e o modo Teclado (acordes tocados por você) imitam o aparelho; o reverb grande é estimativa | [MusicRadar](https://www.musicradar.com/artists/imogen-heap-hide-and-seek), [Ethan Hein](https://ethanhein.substack.com/p/imogen-heap), [Fórum Renoise](https://forum.renoise.com/t/what-kind-of-harmonizer-does-imogen-heap-use/19340) |
| Kanye West (final de Runaway) | Não há créditos técnicos. As descrições falam em Auto-Tune muito distorcido soando como guitarra; a mais citada fala em vocoder. Uma recriação em plugin (Splice) diz que distorção e afinação fazem a maior parte. Daí: distorção Fuzz 80% (aba Auto-Tune), uma voz uma oitava abaixo (25%), timbre abafado (corta agudos em 4,5 kHz). Tudo estimativa | [Wikipedia: Runaway](https://en.wikipedia.org/wiki/Runaway_(Kanye_West_song)), [Mixdown](https://mixdownmag.com.au/features/my-beautiful-dark-twisted-fantasy-a-sonic-analysis-of-kanye-wests-magnum-opus/), [Splice](https://splice.com/blog/?p=5035) |

## Travis Scott: medição do acapella de STARGAZING

O acapella não foi incluído no repositório; serviu só para medir. Os refrões (cerca de 15–32 s e
85–102 s) foram o foco.

| Medida | Resultado | Ajuste no VozTune |
|---|---|---|
| Afinação nos refrões | 67% do tempo a menos de 10 cents da nota, 85% a menos de 20 | Retune 0, Humanize 0 |
| Transição entre notas | Nos versos, salto instantâneo (mediana 0 ms) | Retune 0 (já era) |
| Oscilação em notas longas | cerca de 6 cents (refrão) | Sem Flex-Tune |
| Oitava abaixo | Nenhuma | Oitava −1 desligada |
| Graves | Corte forte abaixo de ~120 Hz | Corta graves 120 Hz (já era) |
| Notas | Primeira parte em Sol menor (refrão em Si bemol, Dó, Ré, Fá) | Tom escolhido no editor |

A segunda parte da música (depois de ~2:13) é bem mais solta (28% a menos de 10 cents), mas o
preset segue o refrão. As configurações de autotune que já existiam bateram com a medição, então
não mudaram.

**Reverb:** a pedido de quem usa o app, o Travis voltou ao reverb da primeira versão (3,5 s, 26%,
escurecer 70%, pré-atraso 30 ms). Na aba Efeitos há agora a "Ambiência pronta" (Seco, Sala, Médio,
Grande) para trocar o reverb de qualquer preset com um clique.

## Reverb: por que ficou mais baixo (dezembro de 2026)

As versões anteriores tinham reverb alto (26 a 32% e caudas de 2,8 a 3,5 s em Travis, Future,
Don e Kanye). Esses valores vinham de blogs de presets, não de engenheiros. A única fonte de
engenheiro que existe é a do Future, e ela fala em **12–15%** de reverb de sala comum. Os guias de
mixagem de rap e trap atuais também descrevem vozes secas (cerca de 8–15% de reverb curto), com o
espaço vindo do delay. Além disso, o reverb é colocado na mixagem, depois da gravação.

| Preset | Antes | Agora |
|---|---|---|
| Natural | 10%, 1,4 s | 5%, 1,0 s |
| T-Pain | 14%, 1,4 s | 6%, 1,0 s |
| Lil Uzi Vert | 14%, 1,8 s | 7%, 1,0 s |
| Young Thug | 20%, 1,6 s | 8%, 1,0 s |
| Travis Scott | 26%, 3,5 s | 10%, 1,8 s (depois voltou para 26%, 3,5 s: ver abaixo) |
| Kanye (808s) | 28%, 3,2 s | 10%, 1,8 s (depois 4%, 1,0 s: ver acima) |
| Don Toliver | 32%, 2,8 s | 12%, 1,8 s |
| Future | 28%, 2,8 s | **13%, 1,2 s, pre-delay 12 ms** (com fonte) |

Os delays não mudaram. Quem quiser a voz mais "molhada" pode subir o reverb no painel de efeitos.

## O que mudou na versão anterior a essa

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
- Sound On Sound, Inside Track: Future 'Draco': https://www.soundonsound.com/techniques/inside-track-future-draco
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
