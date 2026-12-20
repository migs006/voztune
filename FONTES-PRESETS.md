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
| Lil Uzi Vert | Parte com fonte | Retune começava em **20**; a pedido dele passou para **5 a 12** (usei 8). Auto-Tune é sempre o 1º plugin; voz alta e na frente. Largura do estéreo medida na música original (seção "Medição nas músicas originais") | Engenheira Kesha Lee, Sound On Sound ("Inside Track: Lil Uzi Vert") |
| Future | Parte com fonte | Retune abaixo de **~15** "começa a soar robótico" (usei 10). Grava ouvindo Auto-Tune + **delay de 1/4** + reverb. Reverb: D-Verb padrão do Pro Tools, sala comum, **mix 12–15%**, pre-delay **12 ms**. Largura do estéreo medida na música original (seção "Medição nas músicas originais") | Engenheiro Seth Firkins: Complex, Paste Magazine, Red Bull Music Academy, Sound On Sound ("Inside Track: Future 'Draco'") |
| Kanye West (808s) | Parte com fonte | Medido no acapella oficial de "Heartless": afinação travada (69% do tempo a menos de 10 cents da nota), troca de nota em ~30 ms (= retune **20** no VozTune), **sem voz uma oitava abaixo** (−45 dB em f/2), quase sem reverb e **sem eco** (cai 40 dB em 0,5 s no fim da música), timbre escuro (−24 dB em 3–6 kHz em relação a 200–400 Hz), estéreo um pouco aberto (lado 11 dB abaixo do centro). Tom: Si bemol menor | Análise do áudio (acapella enviado pelo usuário); Wikipedia "Heartless" |
| Travis Scott | Parcial | Nenhum engenheiro publicou. Medição do acapella de STARGAZING (abaixo) confirma retune 0. Delay de 1/4 vem dos guias. Reverb grande (3,5 s, 26%) mantido por preferência de quem usa o app. Largura do estéreo medida na música original (seção "Medição nas músicas originais") | Medição própria + blogs/guias (VocalPresets, Onloopin): não oficiais |
| Don Toliver | Estimativa | Nenhum engenheiro publicou. Relato de turnê: reverb do álbum + eco curto + eco longo. Guias: delay baixo de 1/8 pontuada (e reverb de 2–3 s, sem fonte) | Blogs/guias: não oficiais |
| Young Thug | Estimativa | O engenheiro Alex Tumay fala de usar vários Auto-Tunes e regulagens diferentes por artista, sem números. Guias divergem (0 a 30), então usei 20. Largura do estéreo medida na música original (seção "Medição nas músicas originais") | Palestra de Alex Tumay na Red Bull Music Academy |

**Tudo o que não está na coluna "O que tem fonte" é estimativa minha.** Isso inclui EQ,
distorção, dobras (fora a largura do estéreo, medida em alguns presets), quantidade de eco e de reverb e formant.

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

## Instant Crush (Daft Punk)

Na música, a voz do Julian Casablancas passa bastante por um **vocoder** (crítica citada na Wikipedia).
Por isso o preset trava a afinação (Retune 0, Humanize 0) e deixa o timbre
estreito (corta graves em 140 Hz e agudos em 9,5 kHz, presença +3 dB). EQ, dobra e reverb são
estimativa minha.

As 4 vozes extras foram medidas num **arranjo a cappella do refrão em 5 vozes** (um vídeo enviado
pelo usuário; o áudio não entra no projeto). As vozes estão todas no centro do estéreo, então a
análise foi um mapa de notas (saliência harmônica, janela de 0,19 s) dos dois refrões. O vídeo está
no mesmo tom da prévia oficial (Si♭ menor: as notas mais fortes da prévia são Lá♭, Sol♭, Si♭, Mi♭, Ré♭
e Fá). O que o mapa mostrou, e o que o modo **Crush** do harmonizador faz:

| Voz | No vídeo | No VozTune |
|---|---|---|
| Principal | melodia (Si♭3 Lá♭3 Sol♭3 … Dó4 Ré♭4) | sua voz |
| Terça | sempre dois graus da escala abaixo da melodia (Mi♭3 sob Sol♭3, Lá♭3 sob Dó4, Si♭3 sob Ré♭4, Sol♭3 sob Si♭3) | dois graus da escala menor abaixo da sua nota |
| Pedal | Si♭3 parado quase o refrão inteiro | a tônica do tom, na oitava mais perto da sua voz |
| Grave | nota de baixo do acorde, sempre perto de Mi♭3–Sol♭3: Mi♭3 no Mi♭m e no Lá♭, Fá3 no Si♭m, Sol♭3 no Sol♭ | fundamental ou quinta do acorde, na região logo abaixo da sua voz |
| Crunchy | em cima, alternando Mi♭4 (no Mi♭m e no Si♭m) e Fá4 (no Sol♭ e no Lá♭), raspando no acorde | Mi♭ ou Fá logo acima da sua nota, pelo mesmo critério |

Ao vivo não dá para saber em que parte da música você está, então o acorde sai da nota que você
canta, como no refrão medido: Sol♭ cantado → Mi♭m, Dó → Lá♭, Ré♭ → Si♭m, Si♭ → Sol♭ (tabela completa
em `IC_CHORD`, `js/dsp-worklet.js`). Uma nota nova só troca o acorde depois de 0,1 s (notas de
passagem não mexem no grave). Tudo é relativo ao tom escolhido: em Si♭ menor fica igual à música;
num tom maior vale a relativa menor. O que não dá para imitar: no vídeo a primeira linha de cada
refrão é cantada só pela voz principal.

| Preset | O que tem fonte | Fonte |
|---|---|---|
| Instant Crush (Daft Punk) | Voz no vocoder (Retune 0); notas das 4 vozes medidas num arranjo a cappella do refrão no tom da música. EQ, dobra e reverb são estimativa | [Wikipedia: Instant Crush](https://en.wikipedia.org/wiki/Instant_Crush), [prévia oficial na Apple Music](https://music.apple.com/us/album/instant-crush/617154241?i=617154362) |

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

## Medição nas músicas originais (dezembro de 2026)

Para cada preset de música, baixei a **prévia oficial de 30 s** da loja (Apple Music; a do
$uicideboy$ veio do Deezer), separei a música em voz, bateria, baixo e resto com o separador de
faixas **Demucs** e medi a parte que interessa. As prévias e as faixas separadas não estão no
repositório: serviram só para medir.

**Synths.** Para achar o synth na prévia, comparei as notas da recriação (Syntorial ou tutorial)
com as notas da faixa "resto" em cada instante.

| Som | Resultado |
|---|---|
| FE!N | Achado (13–30 s). Ajustado: diferença do espectro de 2,4 para 1,5 dB (detalhes no som) |
| 20 Min (lead) | Achado aos 18,1 s. Na faixa do lead (400 Hz a 5 kHz) o preset já fica a ~1,8 dB da música; nada mudou |
| 20 Min (lead 2) e (hit de serra) | Há trechos parecidos, mas tocam junto com o lead 1; a medida misturaria os dois. Nada mudou |
| Sicko Mode | O trecho existe (4 batidas a cada 0,775 s, como na recriação), mas o separador deixa só os graves do baixo e joga a parte rasgada no "resto", com a bateria por cima. Nada mudou |
| STARGAZING, ASTROTHUNDER, HIGHEST IN THE ROOM, XO Tour Llif3 | A parte do synth não está nos 30 s da prévia (a do Deezer é o mesmo trecho). Nada mudou |
| I No Longer Fear the Razor | A única versão nas lojas é a "(IV)", que tem outros acordes; não é a música da recriação. Nada mudou |
| Run It Up | Não está nas lojas (só no SoundCloud). Nada mudou |

**Vozes.** Medi a voz separada e passei a mesma voz seca (canto sintético e fala) pela cadeia
de efeitos do próprio VozTune (a mesma da exportação), para comparar os mesmos números.

- **Largura do estéreo** (quanto o lado fica abaixo do centro, nos trechos com voz): foi a medida
  confiável. No Heartless deu −11,1 dB, igual ao acapella oficial (−11 dB), e a mesma regulagem dá
  o mesmo número com canto ou fala (±1 dB). Só corrigi quando a música é **mais fechada** que o
  preset: dobras e harmonias do arranjo só abrem a voz, então uma música mais fechada prova que o
  preset abria demais.

| Preset | Música (lado/centro) | Antes | Depois | Mudança |
|---|---|---|---|---|
| Future | Mask Off −21,6 dB, Draco −22,5 dB | −11,8 dB | −22,1 dB | Dobra 30% → 0%, eco 22% → 13% (reverb da fonte mantido) |
| Lil Uzi Vert | XO Tour Llif3 −14,3 dB, 20 Min −17,3 dB | −9,4 dB | −15,4 dB | Dobra 35% → 15% |
| Young Thug | Best Friend −17,2 dB | −8,6 dB | −16,8 dB | Dobra 40% → 10% |
| Travis Scott | STARGAZING −12,5 dB | −7,6 dB | −12,2 dB | Dobra 45% → 20% (reverb grande mantido, a pedido) |
| Kanye West (808s) | Heartless −11,1 dB | −11,7 dB | igual | Já batia |
| Don Toliver | No Idea −10,5 dB | −11,1 dB | igual | Já batia |
| T-Pain | Buy U a Drank −7,9 dB | −18,6 dB | igual | A música é mais aberta, mas a prévia é o refrão com coro; isso é arranjo, não efeito |

- **Velocidade do autotune:** não deu para medir nas prévias. Nos refrões há várias vozes ao
  mesmo tempo e o detector de afinação mistura as notas: o T-Pain (retune 0, o mais travado de
  todos) saiu "menos afinado" que o Heartless, o que é impossível. Os valores de retune ficaram
  os que já tinham fonte ou medição em acapella (STARGAZING e Heartless).
- **Reverb e eco:** em 30 s quase não há fim de frase com silêncio depois (0 a 2 por música), e as
  repetições do eco se confundem com o ritmo da letra. Não mudou nada por essa medida.
- **Voz uma oitava abaixo:** nenhuma das prévias tem (todas abaixo de −26 dB), o que bate com os
  presets (só o final de Runaway usa, e a prévia de Runaway não é o final).
- **Timbre (EQ):** depende da voz de quem canta, não só do efeito; não dá para separar uma coisa da
  outra. Não mudou.
- **Imogen Heap e final de Runaway:** o som depende dos acordes tocados no teclado (Imogen) e de um
  trecho que não está na prévia (Runaway); ficaram como estavam.

## Synth: sons de músicas de trap (dezembro de 2026)

Os sons de músicas famosas de outros gêneros (Jump, Axel F, Stranger Things e outros) foram
trocados por sons de músicas de trap. Quase nenhum produtor publicou o patch exato. As fontes são
receitas de recriação (quase todas da Syntorial), dois tutoriais em vídeo (FE!N no ES2 do Logic e
20 Min no Serum), entrevistas e reportagens.

Os números foram ajustados por medição, não de ouvido. A Syntorial publica o áudio de cada
recriação, e os tutoriais tocam o som pronto no vídeo; para cada som, toquei neste synth as mesmas notas do áudio e comparei o espectro (em
bandas de 1/3 de oitava) e o volume ao longo do tempo. Depois busquei os valores dos knobs que
deixam os dois mais parecidos, mantendo o que a receita fixa (formas de onda, tempos, oitavas). O
vibrato foi medido à parte, pela variação da afinação. A diferença média do espectro, antes e
depois do ajuste:

| Som | Antes | Depois |
|---|---|---|
| Sicko Mode | 21,1 dB | 2,8 dB |
| FE!N | 7,7 dB | 1,9 dB |
| FE!N, pela música original (prévia oficial + separador de faixas) | 2,4 dB | 1,5 dB |
| Run It Up | 12,1 dB | 1,5 dB |
| HIGHEST IN THE ROOM | 3,5 dB | 0,9 dB |
| I No Longer Fear the Razor | 8,1 dB | 5,4 dB |
| ASTROTHUNDER | 17,2 dB | 7,7 dB |
| STARGAZING | 9,8 dB | 4,5 dB |
| 20 Min (lead), pelo tutorial | 9,7 dB | 2,4 dB |
| 20 Min (lead 2), pelo tutorial, sem efeitos | 11,2 dB | 4,7 dB |
| 20 Min (lead 2), pelo tutorial, com efeitos | 13,4 dB | 6,5 dB |
| 20 Min (hit de serra), pelo tutorial | 9,3 dB | 3,7 dB |

O que sobra de diferença vem do que este synth não tem (FM, filtro passa-banda, LFO no volume,
LFO no tempo da música), anotado em cada som. A referência é a recriação (da Syntorial ou do
tutorial), não a música original, com uma exceção: FE!N também foi medido contra a
música original. Baixei a prévia oficial de 30 s da loja, separei o synth do resto com o
separador de faixas Demucs e comparei o synth isolado com este som tocando as mesmas notas.
**XO Tour Llif3** não tem receita nem áudio de referência: o
som é estimativa minha, sem medição, e só os dados da música (tempo, tom, produtor) têm fonte.

Para chegar perto dos tutoriais, o synth ganhou recursos novos (dezembro de 2026): **Afinação ao
soltar** (a nota escorrega quando você solta a tecla, como o lead de 20 Min), **pitch bend** (a
faixa ao lado do teclado e as setas ↑ ↓, para os mergulhos de afinação de FE!N), **Dobra da onda**
(como o Bend +/- do Serum), **Analógico** (desafinação sorteada a cada nota, como o knob Analog do
ES2), **EQ** de grave e agudo e o **filtro de 12 dB/oitava** (o padrão do Serum, mais suave que o
ladder de 24 dB do Moog). O pitch bend tocado durante "Gravar faixa" (ou numa tomada do microfone)
é gravado junto com as notas e entra na reprodução e na exportação.

| Som | Música | Aparelho original | Selo |
|---|---|---|---|
| 20 Min (lead) | 20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.) | Recriação no Serum (tutorial em vídeo) | Parte com fonte |
| 20 Min (lead 2) | 20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.) | Recriação no Serum (tutorial em vídeo) | Parte com fonte |
| 20 Min (hit de serra) | 20 Min, Lil Uzi Vert (2017, prod. Honorable C.N.O.T.E.) | Recriação no Serum (tutorial em vídeo) | Parte com fonte |
| XO Tour Llif3 | XO Tour Llif3, Lil Uzi Vert (2017, prod. TM88) | FL Studio (o plugin do synth não foi confirmado) | Estimativa |
| Run It Up (808 sujo) | Run It Up, Lil Uzi Vert (2016) | Não divulgado (a receita é para qualquer synth subtrativo) | Parte com fonte |
| Sicko Mode (baixo rasgado) | SICKO MODE, Travis Scott (2018) | Não divulgado (a receita é para qualquer synth subtrativo) | Parte com fonte |
| STARGAZING (sino) | STARGAZING, Travis Scott (2018) | Não divulgado (a Syntorial acha que pode ser um sample) | Parte com fonte |
| ASTROTHUNDER (sino) | ASTROTHUNDER, Travis Scott (2018) | Não divulgado | Parte com fonte |
| HIGHEST IN THE ROOM | HIGHEST IN THE ROOM, Travis Scott (2019) | Não divulgado | Parte com fonte |
| FE!N | FE!N, Travis Scott e Playboi Carti (2023) | Não divulgado | Parte com fonte |
| I No Longer Fear the Razor (pad) | I No Longer Fear the Razor Guarding My Heel, $uicideboy$ (2015) | Não divulgado (a receita é para o Vital) | Parte com fonte |
| 808 do trap | O 808 de quase todo trap (Travis Scott, Future, Metro Boomin…) | Roland TR-808 (bumbo afinado, hoje tocado como synth) | Parte com fonte |

### 20 Min (lead)

Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: uma serra com unison quase sem desafinar (0,02); volume com ataque bem curto e soltura de 76 ms; filtro passa-baixa em 1 kHz com um pouco de drive; mono com legato e portamento; e o truque da personalidade: a afinação começa uma oitava abaixo e sobe no ataque (um LFO em modo envelope na afinação) e cai no fim da nota (o envelope de volume também mexe na afinação). Sem efeitos. Aqui a subida é o Envelope de afinação (−12 st) e a queda é o novo knob Afinação ao soltar (−12 st em 76 ms). Medi no áudio do vídeo: a nota sobe uma oitava em uns 30 ms e cai uma oitava logo depois de soltar. Ajustado por medição: toquei as mesmas notas do trecho final do lead e comparei espectro e volume; a diferença média do espectro caiu de 9,7 para 2,4 dB. Usa o filtro de 12 dB/oitava, como o padrão do Serum; com ele o corte medido ficou em 1,3 kHz, perto do 1 kHz do vídeo (com o filtro de 24 dB do Moog a medição pedia 2,2 kHz). A medição também pediu uma voz só (com o desafino de 0,02 o unison quase não aparece), glide de ~180 ms e soltura de ~48 ms.

- Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum): https://www.youtube.com/watch?v=rz2WigQ9ChA
- Complex: entrevista com Honorable C Note: https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd
- Karaoke Version: 20 Min (tempo e tom): https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html

### 20 Min (lead 2)

Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: uma forma de onda das "analog basic shapes" do Serum (o próprio autor não sabe qual), com unison e um pouco de desafino e o Bend +/- em 83; o envelope 1 (volume) com queda longa; o filtro passa-baixa bem fechado, com um pouco de ressonância e drive, aberto a cada nota pelo envelope 2 (em 63%); mono; chorus e um pouco de reverb. Aqui o Bend +/- é o novo knob Dobra. Ajustado por medição: toquei as mesmas notas do trecho do vídeo em que o filtro abre a cada nota (ainda sem efeitos) e comparei espectro e volume; a diferença média do espectro caiu de 11,2 para 4,7 dB. A forma que mais se aproximou foi o Pulso largo com dobra de 50%; filtro de 12 dB/oitava (o do Serum) com corte em ~120 Hz, envelope em 90%, queda de ~2,5 s e saturação no máximo. Depois ajustei chorus e reverb no trecho final, com efeitos: o vídeo diz "um pouco de reverb", mas a medição pediu 60%, e com o chorus daqui (estilo Juno, diferente do chorus do Serum) a diferença ficava maior, então ele ficou desligado (a diferença caiu de 13,4 para 6,5 dB). O reverb e o chorus daqui não são os do vídeo.

- Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum): https://www.youtube.com/watch?v=rz2WigQ9ChA
- Complex: entrevista com Honorable C Note: https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd
- Karaoke Version: 20 Min (tempo e tom): https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html

### 20 Min (hit de serra)

Fonte: o tutorial em vídeo de Ron Garrison, feito no Serum (o produtor da música, Honorable C.N.O.T.E., comentou na prévia do vídeo que estava bem perto). O que o vídeo diz: a serra curta que toca antes da frase; ataque curto, filtro passa-baixa em 1,6 kHz, um pouco de drive, unison de 2 vozes quase sem desafinar. Ajustado por medição: toquei as mesmas 4 notas do trecho do vídeo e comparei espectro e volume; a diferença média do espectro caiu de 9,3 para 3,7 dB. Usa o filtro de 12 dB/oitava, como o Serum; o corte medido ficou em ~2,1 kHz (o vídeo diz 1,6 kHz). A medição também pediu a nota mais curta (queda de ~60 ms até 55%).

- Tutorial em vídeo: How to Recreate the Synths from 20 Min (Serum): https://www.youtube.com/watch?v=rz2WigQ9ChA
- Complex: entrevista com Honorable C Note: https://www.complex.com/music/a/eric-diep/honorable-c-note-interview-on-producing-for-lil-uzi-vert-gucci-mane-trippie-redd
- Karaoke Version: 20 Min (tempo e tom): https://www.karaoke-version.com/custombackingtrack/lil-uzi-vert/20-min.html

### XO Tour Llif3

Os valores do som são estimativa minha, sem comparação com o original: não achei fonte confiável para o synth da melodia nem um trecho do som para medir. O que tem fonte (Wikipedia, HotNewHipHop): TM88 fez o beat no FL Studio, a partir de um beat de uns três anos antes que ele acelerou e picotou, com o Gross Beat mexendo no volume e no tempo; a música está em Si menor, a 155 BPM, com os acordes Sol com sétima maior, Mi menor, Si menor e Lá. O Gross Beat não existe aqui: o "picote" fica por sua conta no teclado.

- Wikipedia: XO Tour Llif3: https://en.wikipedia.org/wiki/XO_Tour_Llif3
- HotNewHipHop: TM88 explica como fez XO Tour Llif3: https://hotnewhiphop.com/64463-tm88-breaks-down-the-making-of-lil-uzi-verts-xo-tour-life-news

### Run It Up (808 sujo)

Receita da Syntorial: mono; volume com ataque 0, queda longa, sustentação 0 e soltura de 950 ms; serra e senoide; filtro passa-baixa com envelope curto; distorção de 59%. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A gravação toca Fá#1 e Mi1. A medição pediu o filtro mais aberto (corte 53%) com menos ressonância (20%), envelope de 35% com queda de ~230 ms, a serra mais baixa que a senoide (30% e 50%) e queda do volume de ~2,4 s. A diferença média do espectro caiu de 12,1 para 1,5 dB.

- Syntorial: Lil Uzi Vert, Run It Up (bass): https://www.syntorial.com/preset-recipe/lil-uzi-vert-run-it-up-bass/

### Sicko Mode (baixo rasgado)

Receita da Syntorial: mono; volume com ataque 0, sustentação 100% e soltura de 20 ms; uma serra e um sub-oscilador de pulso uma oitava abaixo; envelope do filtro com ataque 0 e sustentação 0; distorção no máximo; filtro passa-banda com ressonância de 45%. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). O filtro precisou abrir bem mais do que eu tinha posto (corte 63%, envelope 85%, queda de 1 s) para o rosnado aparecer, e o sub ficou em 15%. A diferença média do espectro caiu de 21,1 para 2,8 dB. O que não dá para igualar: o passa-banda da receita tira a fundamental, e o filtro daqui só corta agudos, então a nota fundamental fica uns 8 dB mais forte que na referência.

- Syntorial: Travis Scott, Sicko Mode (bass): https://www.syntorial.com/preset-recipe/travis-scott-sicko-mode-bass/

### STARGAZING (sino)

Receita da Syntorial: polifônico; volume com ataque de 40 ms, sustentação 0 e queda e soltura longas; 2 vozes de unison; ruído a 35%; filtro passa-banda com ressonância de 70%; sino feito com FM; tremolo (LFO no volume); reverb grande. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). Este synth não tem FM nem passa-banda, então o som foi montado pela medição: um triângulo baixo (20%) na nota tocada e uma quadrada forte (73%) uma oitava acima, que imitam a fundamental fraca da gravação; ruído branco a 45% para a sujeira do FM; ressonância de 95%. A nota que você toca continua sendo a nota que soa (testei deixar a busca mudar a oitava e recusei, porque o som ficava afinado errado). A diferença média do espectro caiu de 9,8 para 4,5 dB. O tremolo da receita não existe aqui.

- Syntorial: Travis Scott, Stargazing (keys): https://www.syntorial.com/preset-recipe/travis-scott-stargazing-keys/

### ASTROTHUNDER (sino)

Receita da Syntorial: mono com legato e portamento de 40 ms; volume com ataque 0, sustentação 0 e queda longa; um pulso estreito; filtro passa-baixa com ressonância de 95% e teclado no filtro; chorus lento e reverb pequeno. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A gravação desliza entre notas (Fá#5 para Mi5, Mi4 para Dó#4), o que aqui sai com o glide em notas ligadas. A medição pediu a onda Tri-serra no lugar do pulso, corte mais baixo (39%) com 90% de teclado, queda de ~0,7 s e soltura de ~150 ms. A diferença média do espectro caiu de 17,2 para 7,7 dB, mas continua a maior entre os presets: nas notas agudas a gravação é quase uma senoide pura, e o filtro daqui, com a ressonância alta, assobia por volta de 2 kHz.

- Syntorial: Travis Scott, Astrothunder (bells): https://www.syntorial.com/preset-recipe/travis-scott-astrothunder-bells/

### HIGHEST IN THE ROOM

Receita da Syntorial: mono com legato e portamento de 40 ms; volume com ataque de 30 ms, sustentação 100% e soltura de 20 ms; duas senoides, uma oitava acima mais baixa; LFO triangular na afinação; um pouco de distorção, eco de 1/4 e reverb pequeno. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A melodia da gravação é Mi, Fá, Sol, Mi, Ré, Dó, Ré, Si (quinta oitava). A medição pediu o oscilador de cima a 30%, o filtro com 80% de teclado e mais saturação (48%). O vibrato da gravação tem ~10 Hz e ~37 cents de pico a pico: os "42 cents" da receita são de pico a pico, então usei ±20 cents (antes eu tinha posto o dobro). A diferença média do espectro caiu de 3,5 para 0,9 dB.

- Syntorial: Travis Scott, Highest In The Room (lead): https://www.syntorial.com/preset-recipe/travis-scott-highest-in-the-room-lead/
- Wikipedia: Highest in the Room: https://en.wikipedia.org/wiki/Highest_in_the_Room

### FE!N

Receita da Syntorial: polifônico; volume com ataque 0, sustentação 60% e soltura de 20 ms; duas serras, a segunda uma oitava acima; 2 vozes de unison; sem filtro; LFO triangular na afinação, em 1/4 da música. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). O erro principal era o filtro: a receita não tem filtro e eu tinha deixado em 85%, o que escurecia o som (agora está todo aberto). A medição também pediu a segunda serra no mesmo volume da primeira, unison de ±8 cents e queda de ~0,9 s. Vibrato: a velocidade bate com a gravação (~2,5 Hz); a profundidade medida na gravação é de uns 30 cents de pico a pico, então usei ±18 cents. A diferença média do espectro caiu de 7,7 para 1,9 dB. Tutorial em vídeo (imamusicmogul, no ES2 do Logic): o som padrão do ES2 com o filtro todo aberto, pouco drive, o knob Analog para desafinar os osciladores, um pouco de chorus e um EQ que tira grave e sobe o agudo. Daqui entraram o Analógico (30%), o chorus I (20%) e o EQ (−2 dB no grave, +2 dB no agudo); com esse EQ a diferença para a recriação da Syntorial, que não usa EQ, sobe de 1,9 para 2,2 dB, então fiquei no meio do caminho entre as duas. O vídeo também mostra o mergulho de afinação antes de cada troca de acorde, feito com pitch bend; medi no áudio do vídeo e ele desce e sobe por volta de 1 a 2 semitons. Para tocar: segure a seta ↓ (ou arraste a faixa de bend para baixo) um pouco antes de trocar de acorde, e na troca seguinte use a seta ↑. Os acordes do vídeo: Mi bemol menor e Si bemol com quarta suspensa (Si♭, Mi♭, Fá). Medido na música original: baixei a prévia oficial de 30 s da loja, separei o synth do resto (voz, bateria e baixo) com o separador de faixas Demucs e comparei 11 s do synth isolado com este som tocando as mesmas notas. Na prévia o synth alterna dois acordes a cada ~1,6 s em que só a nota do meio muda: Lá♭, Si e Mi♭ com Lá♭, Si♭ e Mi♭; no fim da prévia entram os acordes do vídeo (Mi♭, Sol♭, Si♭ e Si♭, Mi♭, Fá), o que confirma o tutorial. A medição pediu o teclado do filtro em 100%, a primeira serra um pouco mais alta (60%), unison de ±10 cents e o agudo do EQ em −1 dB em vez de +2: o original é menos brilhante do que eu tinha deixado. A diferença média do espectro para a música caiu de 2,4 para 1,5 dB (abaixo de 180 Hz não dá para comparar, porque sobra 808 no synth separado). O sub e o chorus quase não mudam o resultado, então ficaram como no tutorial.

- Syntorial: Travis Scott e Playboi Carti, FE!N (keys): https://www.syntorial.com/preset-recipe/travis-scott-playboy-carti-fen-keys/
- Tutorial em vídeo: Making the SYNTH from FE!N (ES2 do Logic): https://www.youtube.com/watch?v=vmsxL-rp1r0
- Música original (prévia oficial na Apple Music): https://music.apple.com/us/album/fe-n-feat-playboi-carti/1708274558

### I No Longer Fear the Razor (pad)

Receita da Syntorial (feita no Vital): polifônico; uma serra com 2 vozes de unison e uma senoide; filtro passa-baixa de 24 dB com 100% de teclado; volume com ataque de 659 ms e soltura de 895 ms; chorus; reverb grande. Ajustado por medição: renderizei este som tocando as mesmas notas da recriação da Syntorial e comparei os dois áudios (espectro em bandas de terço de oitava e envelope de volume). A medição pediu a serra mais baixa e a senoide mais alta (31% e 79%), o filtro mais aberto que os 3,7 kHz da receita, unison de ±8 cents, chorus bem leve (7%) e reverb a 50%. A diferença média do espectro caiu de 8,1 para 5,4 dB. O que não dá para igualar: o compressor multibanda, o equalizador e o pré-atraso de 300 ms do reverb da receita não existem aqui, e o reverb daqui é diferente do Vital.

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
