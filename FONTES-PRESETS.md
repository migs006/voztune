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

## Reverb novo: algorítmico no lugar da convolução (dezembro de 2026)

O reverb da voz deixou de ser uma convolução com ruído e virou um reverb algorítmico: reflexões
iniciais, difusão (como no plate de Dattorro) e uma cauda de 8 linhas realimentadas (FDN) que
oscilam devagar. Os agudos agora morrem antes dos graves, como numa sala de verdade.

Os valores dos presets **não precisaram mudar**. O reverb novo foi calibrado contra o antigo nos
mesmos controles:

- **Tamanho**: a cauda cai 60 dB no tempo escolhido (ex.: 3,5 s no Travis), como antes;
- **Volume**: medido no Chromium com uma voz falada gravada passando pelos dois, em 6 tamanhos
  (0,3 a 8 s) e 4 escurecimentos: o novo fica a no máximo 0,4 dB do antigo;
- **Escurecer**: no antigo ele só mudava o timbre; no novo ele encurta a cauda dos agudos. Foi
  suavizado para que, nos valores dos presets, a diferença de timbre fique entre +0,9 e −1,6 dB
  por banda de oitava (de 250 Hz a 8 kHz).

## Synth: sons de músicas de trap (dezembro de 2026)

Os sons de músicas famosas de outros gêneros (Jump, Axel F, Stranger Things e outros) foram
trocados por sons de músicas de trap. Quase nenhum produtor publicou o patch exato. As fontes são
receitas de recriação (quase todas da Syntorial), entrevistas e reportagens. As receitas usam a
escala de knobs de outros synths ("cutoff 50%" não é igual em todos), então traduzi esses números
de ouvido. Tempos em ms, semitons, cents, porcentagens de volume e quantidades de unison foram
usados como estão. O que este synth não tem (FM, filtro passa-banda, LFO no volume, LFO no tempo da
música) está anotado em cada som. **20 Min** e **XO Tour Llif3** não têm receita publicada: o som é
estimativa minha, e só os dados da música (tempo, tom, produtor) têm fonte.

| Som | Música | Aparelho original | Selo |
|---|---|---|---|
| 20 Min | 20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.) | Não divulgado | Estimativa |
| XO Tour Llif3 | XO Tour Llif3, Lil Uzi Vert (2017, prod. TM88) | FL Studio (o plugin do synth não foi confirmado) | Estimativa |
| Run It Up (808 sujo) | Run It Up, Lil Uzi Vert (2016) | Não divulgado (a receita é para qualquer synth subtrativo) | Parte com fonte |
| Sicko Mode (baixo rasgado) | SICKO MODE, Travis Scott (2018) | Não divulgado (a receita é para qualquer synth subtrativo) | Parte com fonte |
| STARGAZING (sino) | STARGAZING, Travis Scott (2018) | Não divulgado (a Syntorial acha que pode ser um sample) | Parte com fonte |
| ASTROTHUNDER (sino) | ASTROTHUNDER, Travis Scott (2018) | Não divulgado | Parte com fonte |
| HIGHEST IN THE ROOM | HIGHEST IN THE ROOM, Travis Scott (2019) | Não divulgado | Parte com fonte |
| FE!N | FE!N, Travis Scott e Playboi Carti (2023) | Não divulgado | Parte com fonte |
| I No Longer Fear the Razor (pad) | I No Longer Fear the Razor Guarding My Heel, $uicideboy$ (2015) | Não divulgado (a receita é para o Vital) | Parte com fonte |
| 808 do trap | O 808 de quase todo trap (Travis Scott, Future, Metro Boomin…) | Roland TR-808 (bumbo afinado, hoje tocado como synth) | Parte com fonte |

### 20 Min

Ninguém publicou o patch desse synth, então os valores do som são estimativa minha, de ouvido. O que tem fonte: o produtor contou à Complex que a música é praticamente um loop que ele mandou para o Uzi, e o Uzi quis deixar do jeito que estava; a faixa saiu na versão deluxe de Luv Is Rage 2 (Wikipedia). Para tocar junto: uns 123 BPM, em Sol sustenido menor (listagem da Karaoke Version).

- Complex: entrevista com Honorable C Note: https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd
- Wikipedia: 20 Min: https://en.wikipedia.org/wiki/20_Min
- Karaoke Version: 20 Min (tempo e tom): https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html

### XO Tour Llif3

Os valores do som são estimativa minha, de ouvido: não achei fonte confiável para o synth da melodia. O que tem fonte (Wikipedia, HotNewHipHop): TM88 fez o beat no FL Studio, a partir de um beat de uns três anos antes que ele acelerou e picotou, com o Gross Beat mexendo no volume e no tempo; a música está em Si menor, a 155 BPM, com os acordes Sol com sétima maior, Mi menor, Si menor e Lá. O Gross Beat não existe aqui: o "picote" fica por sua conta no teclado.

- Wikipedia: XO Tour Llif3: https://en.wikipedia.org/wiki/XO_Tour_Llif3
- HotNewHipHop: TM88 explica como fez XO Tour Llif3: https://hotnewhiphop.com/64463-tm88-breaks-down-the-making-of-lil-uzi-verts-xo-tour-life-news

### Run It Up (808 sujo)

Receita da Syntorial: mono; volume com ataque 0, queda de 3,75 s, sustentação 0 e soltura de 950 ms (usei esses); serra e senoide a 50% cada (usei 50/50, com o triângulo no lugar da senoide); filtro passa-baixa com ressonância de 50% e envelope de 20% com queda de 90 ms e sustentação 0 (usei esses); distorção de 59% (usei 59%). A Syntorial também observa que o bumbo da música quase não tem grave: o 808 carrega o grave sozinho. O corte e a ressonância foram traduzidos de ouvido, porque a escala dos knobs muda de synth para synth.

- Syntorial: Lil Uzi Vert, Run It Up (bass): https://www.syntorial.com/preset-recipe/lil-uzi-vert-run-it-up-bass/

### Sicko Mode (baixo rasgado)

Receita da Syntorial: mono; volume com ataque 0, sustentação 100% e soltura de 20 ms (usei esses); uma serra a 100% e um sub-oscilador de pulso uma oitava abaixo a 55% (usei a Quadrada, uma oitava abaixo, a 55%); envelope do filtro de 35% com ataque 0, queda de 1,55 s e sustentação 0 (usei esses); distorção no máximo (usei 100%). A receita usa um filtro passa-banda com ressonância de 45%; este synth só tem o passa-baixa do Moog, então usei ressonância de 45% com o corte baixo, que chega perto. O corte foi traduzido de ouvido.

- Syntorial: Travis Scott, Sicko Mode (bass): https://www.syntorial.com/preset-recipe/travis-scott-sicko-mode-bass/

### STARGAZING (sino)

Receita da Syntorial: polifônico; volume com ataque de 40 ms, queda de 2,9 s, sustentação 0 e soltura de 2,6 s (usei esses); 2 vozes de unison espalhadas em 12 cents (usei 2 vozes, ±6 cents); ruído a 35%; filtro com ressonância de 70% e 80% de teclado (usei 80%); reverb grande a 30% (usei 30%, tamanho 85%). A receita faz o sino com FM (uma senoide modulada por um pulso 19 semitons acima), que este synth não tem: no lugar coloquei um triângulo e uma quadrada baixinha uma oitava e uma quinta acima (os mesmos 19 semitons), o que dá um brilho de sino parecido mas não igual. O tremolo da receita (LFO no volume) também não existe aqui. Filtro passa-banda virou passa-baixa; corte, ressonância e ruído foram ajustados de ouvido.

- Syntorial: Travis Scott, Stargazing (keys): https://www.syntorial.com/preset-recipe/travis-scott-stargazing-keys/

### ASTROTHUNDER (sino)

Receita da Syntorial: mono com legato e portamento de 40 ms (usei glide de 40 ms); volume com ataque 0, queda de 2,45 s, sustentação 0 e soltura de 600 ms (usei esses); um pulso de largura 90% (equivale ao pulso estreito, que usei); filtro passa-baixa a 50% com ressonância de 95% e 40% de teclado (usei 40% de teclado e 88% de ressonância, porque perto de 100% o filtro daqui começa a assobiar sozinho); chorus lento a 35% e reverb pequeno a 20% (usei esses).

- Syntorial: Travis Scott, Astrothunder (bells): https://www.syntorial.com/preset-recipe/travis-scott-astrothunder-bells/

### HIGHEST IN THE ROOM

Receita da Syntorial: mono com legato e portamento de 40 ms (usei glide de 40 ms); volume com ataque de 30 ms, sustentação 100% e soltura de 20 ms (usei esses); duas senoides, uma a 80% e outra uma oitava acima a 20% (usei triângulos com o filtro acompanhando o teclado, o que tira quase todos os harmônicos); LFO triangular na afinação de 42 cents (usei ±42 cents); distorção de 3%, eco de 1/4 a 5% com 50% de repetição e reverb pequeno a 10% (usei esses). A receita sincroniza o LFO em 1/32 da música; aqui o LFO é em Hz, então usei uns 10 Hz (estimativa minha).

- Syntorial: Travis Scott, Highest In The Room (lead): https://www.syntorial.com/preset-recipe/travis-scott-highest-in-the-room-lead/
- Wikipedia: Highest in the Room: https://en.wikipedia.org/wiki/Highest_in_the_Room

### FE!N

Receita da Syntorial: polifônico; volume com ataque 0, queda de 1,3 s, sustentação 60% e soltura de 20 ms (usei esses); serra a 80% e outra serra uma oitava acima a 20% (usei esses); 2 vozes de unison espalhadas em 4 cents (usei 2 vozes, ±2 cents); sem filtro (deixei o filtro aberto); LFO triangular na afinação de 28 cents (usei ±28 cents). A receita sincroniza o LFO em 1/4 da música; aqui o LFO é em Hz, então usei uns 2,4 Hz (estimativa minha). O espalhamento estéreo de 10% do unison não existe aqui.

- Syntorial: Travis Scott e Playboi Carti, FE!N (keys): https://www.syntorial.com/preset-recipe/travis-scott-playboy-carti-fen-keys/

### I No Longer Fear the Razor (pad)

Receita da Syntorial (feita no Vital): polifônico; uma serra a 71% com 2 vozes de unison levemente desafinadas e uma senoide a 69% (usei a serra e um triângulo nesses volumes, com o filtro acompanhando o teclado); filtro passa-baixa de 24 dB em ~3,7 kHz, sem ressonância e com 100% de teclado (usei esses); volume com ataque de 659 ms, sustentação 100% e soltura de 895 ms (usei esses); chorus a 27% (usei 27%); reverb a 60% com tamanho de 99% (usei esses). O compressor multibanda, o equalizador e o pré-atraso de 300 ms do reverb da receita não existem aqui.

- Syntorial: $uicideboy$, I No Longer Fear the Razor (pad): https://www.syntorial.com/preset-recipe/uicideboy-i-no-longer-fear-the-razor-guarding-my-heel-pad/

### 808 do trap

Guias de produção concordam na receita: uma senoide em mono, ataque quase zero, queda longa, um envelope de afinação que começa até uma oitava acima e cai em dezenas de ms (usei +12 semitons em ~40 ms), glide de 20 a 200 ms nas notas ligadas (usei ~55 ms) e distorção leve de 15 a 25% (usei 20%). Aqui não há senoide pura: uso o triângulo com o filtro acompanhando a nota, o que tira quase todos os harmônicos.

- MusicProductionWiki: 808 do trap do zero: https://musicproductionwiki.com/articles/how-to-make-trap-808s-from-scratch
- Virzy Guns: anatomia de um 808: https://www.virzyguns.com/blog/trap-beats-anatomy-of-the-perfect-808
- MusicProductionWiki: recriando o 808: https://musicproductionwiki.com/articles/how-to-recreate-the-808-bass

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
