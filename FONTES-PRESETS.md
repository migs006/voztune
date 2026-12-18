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

## Synth: sons de músicas famosas (dezembro de 2026)

Quase nenhum artista publicou o patch exato. As fontes são receitas de recriação (Syntorial,
MusicRadar, Reverb e outras), entrevistas e reportagens. As receitas usam a escala de knobs de outros
synths ("cutoff 85%" não é igual em todos), então traduzi esses números de ouvido. Tempos em ms,
semitons, cents, divisões de eco e quantidades de unison foram usados como estão.

Para chegar nesses sons o synth ganhou: modo **Poli** (acordes), **unison**, **PWM**, **envelope de
afinação**, **arpejador** e **chorus/eco/reverb** próprios. O chorus imita o do Juno (dois atrasos de
1,7 a 5,3 ms oscilando em sentidos opostos, ~0,5 Hz no I e ~0,8 Hz no II): esses números são
aproximados, não achei a especificação oficial.

| Som | Música | Aparelho original | Selo |
|---|---|---|---|
| Jump | Jump, Van Halen (1984) | Oberheim OB-X / OB-Xa (as fontes divergem) | Parte com fonte |
| The Final Countdown | The Final Countdown, Europe (1986) | Roland JX-8P + Yamaha TX816 (o riff foi composto num Korg Polysix) | Parte com fonte |
| Axel F | Axel F, Harold Faltermeyer (1984) | Roland Jupiter-8 | Parte com fonte |
| G-funk (Nuthin' but a G Thang) | Nuthin' but a "G" Thang, Dr. Dre (1992) | Minimoog | Parte com fonte |
| I Feel Love | I Feel Love, Donna Summer (1977) | Moog modular | Parte com fonte |
| Sweet Dreams | Sweet Dreams (Are Made of This), Eurythmics (1983) | Roland SH-101 + Oberheim OB-X | Parte com fonte |
| Take On Me | Take On Me, a-ha (1985) | Roland Juno-60 (dobrado por outro synth, talvez um DX7) | Parte com fonte |
| Blinding Lights | Blinding Lights, The Weeknd (2019) | Nunca confirmado (a aposta mais comum é um Roland Juno-60) | Estimativa |
| Levels (supersaw) | Levels, Avicii (2011) | Não confirmado (provavelmente um synth de software, como o Sylenth1) | Parte com fonte |
| Da Funk | Da Funk, Daft Punk (1995) | Roland TB-303 + pedal de distorção | Estimativa |
| Lucky Man | Lucky Man, Emerson, Lake & Palmer (1970) | Moog modular | Parte com fonte |
| Popcorn | Popcorn, Hot Butter (1972) | Moog | Parte com fonte |
| Cars | Cars, Gary Numan (1979) | Minimoog (e um Polymoog nas camadas de cima) | Parte com fonte |
| Stranger Things (arpejo) | Tema de Stranger Things, Kyle Dixon e Michael Stein (2016) | Oberheim Two-Voice (arpejo), Roland SH-2 (baixo) | Parte com fonte |
| 808 do trap | O 808 de quase todo trap (Travis Scott, Future, Metro Boomin…) | Roland TR-808 (bumbo afinado, hoje tocado como synth) | Parte com fonte |

### Jump

Receita da Syntorial: volume com ataque 0, queda de 10 s, sustentação 0 e soltura de 80 ms (usei esses); filtro passa-baixa com ressonância de 25% (usei 25%); reverb médio a 30% (usei 30%); serras desafinadas. MusicRadar: o envelope do filtro abre um pouco mais devagar que o do volume, e cada uma das 8 vozes do Oberheim soava um pouco diferente (por isso o unison e a desafinação entre osciladores). Reverb.com: um chorus/eco de BBD deixa o som perto da gravação. O corte e a quantidade de envelope são estimativa minha, porque a escala dos knobs muda de synth para synth.

- Syntorial: Van Halen, Jump (brass): https://www.syntorial.com/preset-recipe/van-halen-jump-brass/
- MusicRadar: como fazer o som de Jump: https://www.musicradar.com/tuition/tech/how-to-make-a-van-halen-jump-style-synth-sound-213604
- Reverb.com: os synths de Jump: https://reverb.com/news/the-synth-sounds-of-van-halens-jump

### The Final Countdown

MusicRadar cita entrevista do tecladista Mic Michaeli: o som era o Roland JX-8P somado a um Yamaha TX816. A receita da MusicRadar usa corte baixo (37%), envelope alto (75%) e envelope do filtro com ataque 26%, queda 18% e sustentação 66% (usei sustentação 66%). Outras recriações descrevem duas serras levemente desafinadas, ressonância baixa e um ataque do filtro de uns 50 a 100 ms para o metal "inchar" (usei 80 ms). O TX816 é FM, que este synth não faz: a camada FM fica de fora.

- MusicRadar: os 40 maiores sons de synth, nº 19: https://www.musicradar.com/how-to/the-40-greatest-synth-sounds-of-all-time-no-19-europe-the-final-countdown
- The Synth Source: os synths de The Final Countdown: https://thesynthsource.com/what-synths-were-used-in-the-final-countdown/
- Syntorial: Europe, Final Countdown (lead): https://www.syntorial.com/preset-recipe/final-countdown-europe-lead/

### Axel F

Receita da Syntorial: mono, uma onda de pulso largo (80%), unison de 2 vozes com 4 cents de diferença (usei ±2), volume com ataque de 10 ms, sustentação 100% e soltura de 70 ms (usei esses); eco de 1/8 com 30% de volume e 30% de repetição (usei esses). MusicRadar: filtro em uns três quartos, pouca ressonância e um pouco de vibrato no LFO. O corte e o vibrato são estimativa minha.

- Syntorial: Harold Faltermeyer, Axel F: https://www.syntorial.com/preset-recipe/harold-faltermeyer-axel-f-lead/
- MusicRadar: o som de Axel F: https://www.musicradar.com/tuition/tech/get-the-sound-of-harold-faltermeyers-axel-f-541573
- Wikipedia: Axel F: https://en.wikipedia.org/wiki/Axel_F

### G-funk (Nuthin' but a G Thang)

Receita da Syntorial: mono com legato e glide de 10 ms; duas serras, uma +1 e outra −1 cent, cada uma a 50%; passa-baixa; envelope do filtro com ataque de 2150 ms e quantidade de 10%; volume com ataque 0, sustentação 100% e soltura de 20 ms (usei todos esses). O corte é estimativa minha. Toque nas notas agudas: o "chorinho" vem do glide entre notas seguradas.

- Syntorial: Dr. Dre, Nuthin' But a G Thang: https://www.syntorial.com/preset-recipe/dr-dre-nuthin-but-a-g-thang-lead/
- Wikipedia: Funky Worm (a origem do som): https://en.wikipedia.org/wiki/Funky_Worm

### I Feel Love

Receita da Syntorial: mono, passa-baixa a 40%, envelope do filtro com 50% e queda de 250 ms, volume com queda de 650 ms, sustentação 0 e soltura de 220 ms, chorus a 50% (usei esses). MusicRadar: serra de 16', ataque 0 e a queda do filtro um pouco maior que a do volume; ressonância perto de 32 e eco de 1/16 com pouca repetição. O próprio Moroder contou que deixou o baixo original na esquerda e o eco na direita: o eco pingue-pongue faz a repetição sair na direita. A MusicRadar também fala em eco de tercina, então vale testar 1/16 tercina.

- Syntorial: Donna Summer, I Feel Love (bass): https://www.syntorial.com/preset-recipe/donna-summer-i-feel-love-bass/
- MusicRadar: baixo no estilo Giorgio Moroder: https://www.musicradar.com/tuition/tech/how-to-make-a-giorgio-moroder-style-bassline-209902
- MusicRadar: os 40 maiores sons de synth, nº 3: https://www.musicradar.com/news/donna-summer-i-fee-love-best-synth-sound
- Sound On Sound: Classic Tracks, I Feel Love: https://www.soundonsound.com/techniques/classic-tracks-donna-summer-feel-love

### Sweet Dreams

Receita da Syntorial (baixo): onda de pulso a 50%, passa-baixa a 80%, LFO triângulo de 1/8 na largura do pulso com 20%, chorus a 40% lento e eco de 1/16 com 10% e sem repetição (usei esses; o LFO daqui é em Hz, então ajustei para ~4 Hz, que é 1/8 a 125 BPM). MusicRadar e Gearnews: o riff junta um SH-101 com um OB-X, um de cada lado. O corte e o envelope são estimativa minha.

- Syntorial: Eurythmics, Sweet Dreams (bass): https://www.syntorial.com/preset-recipe/eurythmics-sweet-dreams-are-made-of-this-bass/
- MusicRadar: os 40 maiores sons de synth, nº 7: https://www.musicradar.com/news/the-40-greatest-synth-sounds-of-all-time-no-7-eurythmics-sweet-dreams-are-made-of-this
- Gearnews: como soar como Eurythmics: https://www.gearnews.com/how-to-sound-like-eurythmics/

### Take On Me

Receita da Syntorial: mono, onda de pulso a 50% (quadrada), volume com ataque 0, sustentação 100% e soltura de 240 ms, reverb a 10% (usei a quadrada, a soltura e o reverb). Receita da Synthsounds: quadrada + serra uma oitava abaixo, unison de 2, corte baixo com envelope perto do máximo, envelope do filtro com sustentação de 45% e chorus (usei esses). A sustentação do volume (60%) é um meio-termo meu entre as duas receitas.

- Syntorial: a-ha, Take On Me: https://www.syntorial.com/preset-recipe/a-ha-take-on-me-lead/
- Synthsounds: o lead de Take On Me: https://www.synthsounds.co/patch/a-ha/take-on-me/synth-lead
- MusicRadar: os 40 maiores sons de synth, nº 8: https://www.musicradar.com/how-to/the-40-greatest-synth-sounds-of-all-time-no-8-a-ha-take-on-me

### Blinding Lights

O synth do lead nunca foi confirmado. Reverb Machine: a onda é uma mistura de pulso e serra, e a largura vem do unison e do chorus. Soundfly: unison de 4 vozes e chorus. Recriações em Serum usam serras com 4 vozes levemente desafinadas. Usei serra + pulso, unison de 4 e chorus II. O eco e o reverb são estimativa minha. A música é rápida (~171 BPM): acerte o BPM do projeto para o eco cair no tempo.

- Reverb Machine: como The Weeknd fez Blinding Lights: https://reverbmachine.com/blog/how-the-weeknd-created-blinding-lights/
- Soundfly: o lead de Blinding Lights no Analog: https://flypaper.soundfly.com/produce/how-to-build-the-weeknds-blinding-lights-synth-lead-in-abletons-analog/
- Notetracks: análise de Blinding Lights: https://notetracks.com/blog/behind-the-track-the-weeknds-blinding-lights-production-and-arrangement-breakdown

### Levels (supersaw)

Receita da Syntorial: ondas de pulso, todos os osciladores com unison de 4 vozes e 13 cents de diferença (usei 4 vozes, ±6,5 cents), passa-baixa e eco. Guias de supersaw (Attack Magazine) usam 7 a 8 vozes: aqui o máximo é 5, então o som fica um pouco mais fino. A segunda camada uma oitava acima, o eco e o reverb são estimativa minha.

- Syntorial: Avicii, Levels: https://www.syntorial.com/preset-recipe/avicii-levels-lead/
- Attack Magazine: supersaw no Sylenth: https://www.attackmagazine.com/technique/synth-secrets/sylenth-supersaw/

### Da Funk

Reverb Machine (citando entrevista de 1997) e Wikipedia: a linha é de um TB-303 passando por um pedal de distorção. Uma análise de estudante cita serra, corte e ressonância altos e acento leve. Não há valores publicados: corte, ressonância, saturação e glide são estimativa minha. O TB-303 só tem um oscilador, por isso os outros dois ficam desligados.

- Reverb Machine: os synths de Homework: https://reverbmachine.com/blog/daft-punk-homework-synth-sounds/
- Wikipedia: Da Funk: https://en.wikipedia.org/wiki/Da_Funk
- Attack Magazine: os baixos do Daft Punk: https://www.attackmagazine.com/technique/passing-notes/daft-punk-basslines-the-ultimate-guide/

### Lucky Man

Receita da Syntorial: mono com legato e glide de 70 ms; oscilador 1 de pulso e oscilador 2 senoide; unison de 2 vozes com 17 cents de diferença (usei ±8,5); passa-baixa a 85%; volume com ataque 0, sustentação 100% e soltura de 20 ms; reverb a 20% (usei todos esses; no lugar da senoide uso o triângulo, a forma mais próxima daqui). Fóruns lembram que o glide é o centro do som e que o original era o Moog modular, não o Minimoog.

- Syntorial: ELP, Lucky Man: https://www.syntorial.com/preset-recipe/emerson-lake-and-palmer-lucky-man-lead/
- Digital Trends: o Moog de Lucky Man: https://www.digitaltrends.com/music/the-late-greg-lake-and-the-synth-of-lucky-man/

### Popcorn

Syntorial: onda quadrada tocada nas oitavas agudas, com envelope de volume curto que dá o som de "pluck". ToneDB: ataque rápido, queda curta e sustentação baixa no filtro e no volume; passa-baixa com ressonância média para alta. MusicRadar: ataque, sustentação e soltura em zero, e a queda só o suficiente para ouvir a nota. Os tempos exatos são estimativa minha.

- Syntorial: Hot Butter, Popcorn: https://www.syntorial.com/preset-recipe/hot-butter-popcorn-lead/
- ToneDB: o synth de Popcorn: https://www.tonedb.co/tones/hot-butter/popcorn/synth
- MusicRadar: como recriar sons clássicos: https://www.musicradar.com/how-to/how-to-recreate-classic-synth-sounds-on-hardware-or-softsynths

### Cars

MusicRadar: os osciladores 1 e 2 em 16', filtro quase todo aberto e sem ressonância (usei esses); o Minimoog não tem PWM, então o som usa as formas de pulso fixas; o riff foi gravado duas vezes, uma em cada lado (aqui um chorus leve faz esse papel, estimativa minha). Numan contou que não sabia regular o Minimoog e tocou no som que estava nele. O reverb é estimativa minha.

- MusicRadar: como recriar o som de Cars: https://www.musicradar.com/artists/gary-numan-cars-sound-of-repub
- MusicRadar: Gary Numan e o Minimoog: https://www.musicradar.com/news/gary-numan-pleasure-principle
- Wikipedia: Cars: https://en.wikipedia.org/wiki/Cars_(song)

### Stranger Things (arpejo)

Splice: 84 BPM, Mi menor, arpejo de Dó com sétima maior (Dó, Mi, Sol, Si) subindo e descendo em semicolcheias (usei o arpejador Sobe e desce em 1/16; acerte o BPM do projeto para 84). Roland: o arpejo foi tocado num Oberheim. Syntorial: som curto e "plucado", envelope do filtro com ataque 0, queda de 50 ms, sustentação 0 e quantidade de 10% (usei esses). Guias: muito eco e reverb escuro, e um pouco de chorus. Duas serras (o Two-Voice tem dois osciladores), o corte e as quantidades de eco e reverb são estimativa minha.

- Splice: recriando o tema de Stranger Things: https://splice.com/blog/recreating-stranger-things-theme/
- Roland: o som por trás de Stranger Things: https://articles.roland.com/stranger-things-kyle-dixon-and-michael-stein/
- Syntorial: Survive, Stranger Things (arp): https://www.syntorial.com/preset-recipe/survive-stranger-things-theme-arp/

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
