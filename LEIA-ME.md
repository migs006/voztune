<img src="studio/src/assets/favicon.svg" width="72" alt="Logo do YouTune: um diapasão em forma de Y">

# YouTune: autotune ao vivo no navegador

Recebe o áudio do microfone, corrige a afinação em tempo real e aplica a cadeia de
efeitos (EQ, saturação, dobra de voz, delay e reverb). Tem presets de estilo
inspirados em rappers e grava em WAV.

## Como abrir

**No site:** https://migs006.github.io/voztune/ (Chrome ou Edge). Cada mudança enviada ao GitHub
aparece no site cerca de 1 minuto depois; use Ctrl+Shift+R para recarregar sem cache.

**No computador:** rode `iniciar-windows.bat` ou `iniciar-mac-linux.sh` (precisa do Python) e abra
http://localhost:8000. Abrir o `index.html` com dois cliques não funciona mais: a interface nova
usa módulos JavaScript, que o navegador só carrega por um servidor.

## Como usar

O menu da esquerda tem uma entrada por função: **Auto-Tune** (afinar voz), **Synths** (tocar e gravar
sons de sintetizador), **Modificar música** (grave, velocidade, efeitos) e **Mesa de DJ** (misturar duas
músicas). Abaixo ficam os seus projetos, a Biblioteca e as configurações.

Para afinar uma voz:

1. Em **Auto-Tune**, clique em **Novo projeto**, arraste um arquivo de áudio para a área de importação
   ou abra a **voz de demonstração**.
2. No editor, escolha um **preset**. O **tom é achado sozinho** (veja abaixo); dá para trocar o **Tom** e a **Escala** à mão.
3. Ajuste **Retune Speed**, **Humanize**, **Flex-Tune**, **Pitch** e **Formant**. A curva cinza é a
   afinação original; a verde, a corrigida.
4. Use **A/B** para comparar com o original e **Exportar** para baixar em WAV ou MP3.
5. Para gravar: troque o editor para **Microfone**, ponha **fone de ouvido**, ligue o microfone e
   clique no botão de gravar. A gravação vira um projeto e pode ser reprocessada depois.
   - **Ganho de entrada** (o quadro verde ao lado do botão de gravar): quanto a sua voz é
     amplificada na gravação. Cante e ajuste até a dica embaixo dizer "Nível bom"; se disser
     "Alto demais", abaixe. É o mesmo ajuste de Configurações → Ganho do microfone.
   - **Ouvir no fone** liga o retorno da sua voz com o Auto-Tune, e **Volume do fone** ao lado
     controla o quanto você se ouve. Esse volume não muda a gravação nem o que vai para chamadas.

Dentro do editor a barra lateral some para sobrar espaço; a logo no canto superior esquerdo volta
para a página Auto-Tune.

Atalhos no editor: Espaço (tocar/pausar), B (comparar A/B), Home (voltar ao início),
Ctrl+Z / Ctrl+Shift+Z (desfazer/refazer), Ctrl+S (salvar o projeto). Duplo clique num controle volta ao valor padrão.
Na página **Synths**, as letras tocam o synth (veja abaixo).

**Salvar:** todo projeto novo começa como **rascunho** ("Não salvo" no topo do editor) e não aparece
em Meus projetos. Para guardar, clique em **Salvar** ou aperte **Ctrl+S**. Se você sair do editor
(ou fechar o site) sem salvar, o rascunho é descartado, junto com a gravação ou o arquivo que só ele
usava; beats ficam na Biblioteca. Depois de salvo, as mudanças do projeto são guardadas sozinhas.

Projetos, áudios e exportações ficam salvos **no próprio navegador** (IndexedDB). Limpar os dados
do site apaga tudo; a aba **Armazenamento** das configurações mostra o espaço usado.

Se o navegador ficar sem espaço, aparece um aviso no topo da tela. As mudanças vão para uma
cópia de segurança e voltam sozinhas ao abrir o site de novo. Se nem a cópia couber, o aviso
pede para não fechar a aba e liberar espaço (apague exportações ou áudios antigos na Biblioteca);
o botão **Tentar de novo** salva assim que houver espaço. Uma exportação que não couber em
Arquivos processados é baixada do mesmo jeito, e uma gravação que não couber na Biblioteca é
baixada como WAV para não se perder. Arquivos processados guarda as 200 exportações mais
novas; as mais antigas saem com o arquivo junto.

Dá para usar o YouTune em duas abas ao mesmo tempo: o que muda numa aba aparece na outra, e
nenhuma apaga o trabalho da outra ao salvar (se as duas mexerem no mesmo projeto, fica a edição
mais recente). Um rascunho aberto numa aba não é descartado quando o site é aberto em outra.

## Cantar em cima de um beat

1. No editor, clique em **Adicionar beat** (no topo) e escolha o instrumental (WAV, MP3…).
   O beat fica na **Biblioteca** (filtro Beats) e pode ser usado em outros projetos.
2. O YouTune detecta o **BPM** do beat e já coloca o eco no tempo dele.
3. No modo **Microfone**, use **fone de ouvido**. **Tocar beat** serve para ensaiar; ao clicar em
   gravar, o beat recomeça do início junto com a gravação. A tomada é cortada pelo atraso de ida e
   volta do som (saída até o fone + entrada do microfone), então a voz fica no tempo do beat.
4. No modo **Arquivo**, o beat toca junto com a voz. O volume dele fica na janela **Beat**.
5. Em **Exportar**, deixe **Com o beat** ligado para baixar a música pronta (voz + beat), ou
   desligue para baixar só o vocal. A música pronta tem o comprimento do beat e é abaixada
   automaticamente se passar de 0 dBFS.

## Coro tocado pelo teclado (Hide and Seek)

Em *Hide and Seek*, a Imogen Heap tocava os acordes num teclado e um harmonizador fazia cópias da voz
dela em cada nota. No YouTune, escolha o preset **Imogen Heap** ou, no Harmonizador, **Vozes: Teclado**.
Aparece o **teclado do coro** embaixo do gráfico:

- Segure as notas do acorde (até 4) na tela ou nas letras **A W S E D F T G Y H U J K O L P Ç**
  (Z e X mudam a oitava) e cante. Cada nota vira uma cópia da sua voz, exatamente naquela nota;
  sem tecla segurada sai só a sua voz. O acorde pode mudar mesmo com você segurando a mesma nota.
- **Microfone**: os acordes que você tocar enquanto grava a voz viram a faixa de acordes, junto
  com a tomada.
- **Arquivo**: **Gravar acordes** toca o áudio a partir do cursor e grava o que você tocar.
  A faixa aparece em azul no gráfico, toca junto e entra na exportação.

## Instant Crush (5 vozes)

O preset **Instant Crush (Daft Punk)** usa o modo **Crush** do harmonizador: você canta a melodia e
mais 4 cópias da sua voz entram sozinhas, como no refrão cantado em 5 vozes:

- **Grave**: a nota de baixo do acorde, logo abaixo de você; o acorde muda conforme a nota que você canta.
- **Terça**: dois graus da escala abaixo de você.
- **Pedal**: a nota principal do tom, parada.
- **Crunchy**: uma voz em cima que "raspa" no acorde.

Para ficar igual à música, o tom deve ser **A#** com a escala **Menor natural**; o botão **Usar o tom
da música** faz isso. Os detalhes da medição estão em `FONTES-PRESETS.md`.

## Tom automático

O tom é o conjunto de notas em que a voz pode cair. Você não precisa escolher: em projetos novos o
YouTune acha sozinho, nesta ordem:

1. pelo **beat**, se ele tiver melodia (só bateria não serve);
2. pela **sua voz**, no arquivo ou ao vivo (o primeiro palpite sai depois de uns 3 segundos cantando);
3. antes de ter voz ou beat, pelo tom da música original, só no preset Instant Crush.

Embaixo do nome do tom aparece de onde ele veio. Se a voz pular para notas estranhas, clique em **Tentar
outro tom**, que passa pelos quatro mais prováveis. Escolher o tom ou a escala à mão desliga o automático;
**Detectar** liga de novo. Projetos antigos continuam com o tom que tinham.

O detector pode errar, em geral por uma nota ou duas, quando a voz usa poucas notas.

## Synth (estilo Minimoog)

A página **Synths** (menu da esquerda) toca os mesmos sons sem precisar de um projeto de voz: escolha o
som, toque, aperte **Gravar** e depois ouça, salve na Biblioteca ou baixe em WAV.

O editor de voz não tem mais a aba Synth. Ela só aparece em projetos que já usavam o synth (ligado na voz ou com
faixa gravada), para dar para mudar ou tirar. O sintetizador é inspirado no Minimoog, com alguns recursos de synths
posteriores (Oberheim, Juno) para chegar nos sons das músicas:

| Parte | O que tem |
|---|---|
| Osciladores | 3, cada um com forma de onda (Triângulo, Tri-serra, Serra, Quadrada, Pulso largo, Pulso estreito), oitava em pés (32' a 2'), semitom, ajuste fino em cents, volume e **dobra** (entorta a onda sem mudar a nota, como o Bend +/- do Serum) |
| Ruído | Branco ou rosa, com volume |
| Filtro | Passa-baixa com duas inclinações: **24 dB** (o ladder de 4 polos do Moog; com a ressonância no máximo ele assobia sozinho) ou **12 dB** (mais suave, o padrão do Serum). Corte, ressonância, quantidade do envelope, teclado no filtro e saturação do mixer |
| Envelopes | ADSR do filtro e ADSR do volume |
| LFO | Triângulo, quadrada ou aleatório; velocidade, vibrato (afinação) e no filtro |
| Glide | Desliza de uma nota para a outra enquanto a anterior ainda soa |
| Vozes | **Mono** (a última tecla manda, com legato) ou **Poli** (até 6 notas, para acordes); **unison** de até 5 vozes desafinadas por oscilador (o som "supersaw"); **Analógico** desafina cada nota um pouco, diferente a cada vez (como o knob Analog do ES2) |
| PWM | O LFO abre e fecha a largura das ondas de pulso (o som que "gira" do Juno e do SH-101) |
| Afinação | No ataque, a nota começa acima (ou abaixo) e cai até a nota certa: a "pancada" do 808. **Ao soltar**, a nota escorrega para cima ou para baixo enquanto some (o synth de 20 Min). **Pitch bend**: a faixa ao lado do piano ou as setas ↑ e ↓, com alcance de 1 a 12 semitons (os mergulhos de FE!N); o bend tocado durante a gravação entra na faixa e na exportação |
| Arpejador | Sobe, desce, sobe e desce ou aleatório, de 1 a 3 oitavas, na divisão escolhida e no BPM do projeto |
| Efeitos do synth | EQ de grave e agudo, chorus estilo Juno (I e II), eco no tempo da música (com pingue-pongue) e reverb, em estéreo. Valem para o teclado e a faixa; o synth na voz usa os efeitos da voz |

O menu **Som** tem os **sons básicos** (Lead clássico, Baixo Moog, Sub grave, Metais, Assobio, Pad
lento, Ácido) e os **sons de músicas de trap**: o synth de 20 Min (os três sons do tutorial em Serum
num só, ajustado contra a música) e XO Tour Llif3 (Lil Uzi Vert), o 808 sujo
de Run It Up, o baixo rasgado de SICKO MODE, os sinos de STARGAZING e ASTROTHUNDER, o lead de
HIGHEST IN THE ROOM, o synth de FE!N, o pad de I No Longer Fear the Razor ($uicideboy$) e o 808 do
trap. Os sons que têm receita ou tutorial publicado foram ajustados medindo o áudio da recriação,
não de ouvido. Quando a parte do synth aparece na prévia oficial da música, ele também foi
conferido contra a música original (FE!N e 20 Min foram ajustados assim). Nos presets de voz,
a largura do estéreo de Future, Lil Uzi Vert, Young Thug e Travis Scott foi medida nas músicas. Como nos presets de voz, cada um mostra o selo (**Com fonte**, **Parte com fonte** ou **Estimativa**) e o botão **De onde vêm esses valores?**
(detalhes em [FONTES-PRESETS.md](FONTES-PRESETS.md)). Trocar o som não mexe nos dois volumes de saída:

- **Na voz** (só na aba Synth desses projetos antigos): o synth toca a nota que você canta, já corrigida pelo Auto-Tune (com o Pitch), junto
  com a voz: ao vivo, na gravação e na exportação. Em 100% ele fica com o mesmo volume da voz.
  Use as oitavas dos osciladores para ele tocar abaixo ou acima de você. Desliga junto com o Auto-Tune.
- **Teclado**: volume do synth tocado à mão. O piano fica no alto da página Synths (e embaixo da linha do tempo, nos projetos antigos): clique (ou arraste) nas teclas, ou use o teclado do computador como nas DAWs:
  **A W S E D F T G Y H U J K O L P Ç** (A = Dó, W = Dó#…); **Z** e **X** descem e sobem uma oitava;
  segurar **↓** ou **↑** faz pitch bend (volta ao soltar).
  Cada tecla do piano mostra a letra correspondente (as letras somem em telas de toque).
  Como no Minimoog, tocando ligado (sem soltar a tecla anterior) os envelopes não recomeçam e o glide aparece.

**Faixa do synth (projetos antigos):** no modo **Arquivo**, clique em **Gravar faixa**. O áudio do projeto toca a
partir do cursor e o que você tocar vira a faixa, desenhada em laranja no gráfico de notas
(o pitch bend que você fizer, com as setas ou a faixa de bend, é gravado junto).
Gravar de novo substitui só o trecho tocado; **Apagar** limpa a faixa e Ctrl+Z desfaz. A faixa
toca junto com a voz e, em **Exportar**, entra com a opção **Com a faixa do synth**.

## Usar a voz com efeito no Discord, Meet ou Zoom

O navegador não consegue criar um microfone novo no computador. Por isso a voz processada vai
para um **cabo de áudio virtual** gratuito, e o programa da chamada usa a outra ponta dele como
microfone.

1. Instale o cabo uma vez: **VB-CABLE** no Windows (https://vb-audio.com/Cable/, instale como
   administrador e reinicie) ou **BlackHole 2ch** no Mac (https://existential.audio/blackhole/).
   Depois feche e abra o navegador.
2. No editor, modo **Microfone**, clique em **Usar em chamadas**, escolha "CABLE Input" (ou
   "BlackHole 2ch") e ligue **Enviar a voz para a chamada**.
3. No Discord/Meet/Zoom, escolha como microfone **CABLE Output** (ou "BlackHole 2ch"). No Discord,
   em Voz e vídeo, desligue Supressão de ruído, Cancelamento de eco e Controle automático de
   ganho: eles tratam o Auto-Tune como ruído e cortam o efeito.
4. Use fone de ouvido e deixe o editor aberto (a aba pode ficar em segundo plano).

Funciona no Chrome e no Edge no computador. O atraso extra fica perto de 50 a 80 ms.

## Tema

Modo escuro ou claro pelo botão de sol/lua na barra lateral, ou em
**Configurações → Aparência** (onde também há a opção **Sistema**, que segue o computador).

## Controles de afinação

| Controle | O que faz |
|---|---|
| Retune Speed | Velocidade com que a voz é puxada para a nota. **0 ms = efeito robótico** (T-Pain). 50 a 150 ms soa natural. |
| Humanize | Deixa a correção mais lenta em notas longas, preservando o vibrato. |
| Flex-Tune | Só corrige quando a nota está longe do alvo; notas quase certas ficam como foram cantadas. 0% corrige tudo. |
| Tom e Escala | Notas permitidas. Clique nas teclas do piano (ou na lateral do gráfico) para montar uma escala própria. |
| Pitch | Muda a altura em semitons (±12 = uma oitava). |
| Formant | Muda o timbre (mais grosso ou mais fino) sem mudar a nota. |
| Mix | Proporção entre voz afinada e voz original. |
| Oitava | Soma uma segunda voz sua, uma oitava mais grave (efeito do 808s). |
| Vibrato criado | Faz a nota já corrigida oscilar, como o "Create Vibrato" do Auto-Tune. **Vibrato** é a profundidade (cents para cada lado, 0 desliga), **Velocidade** quantas vezes por segundo (cantores: 5 a 6,5 Hz) e **Atraso** quanto tempo depois do início da nota ele começa (notas curtas ficam retas). Aparece na linha verde do gráfico. Combina com Retune rápido, que tira o vibrato original. |
| Distorção | Distorce a voz já afinada, com o volume igual. Estilos: **Leve** (válvula, aquece), **Rádio** (megafone/telefone) e **Fuzz** (voz virando guitarra, como no final de Runaway). Diferente da Saturação dos Efeitos, funciona mesmo com os Efeitos desligados. |
| Harmonizador | Cópias da sua própria voz cantando as outras notas do acorde, como em *Hide and Seek* (Imogen Heap). **Vozes**: Terça, Acorde ou Coral montam o acorde pela escala a partir da nota cantada (precisam do tom certo); **Teclado** usa as notas que você segura no teclado do coro (veja abaixo); **Crush** imita o refrão de *Instant Crush* (veja abaixo). |
| Botão de energia | Liga/desliga a correção ou os efeitos, cada um no seu painel. |

### Editar notas no gráfico

No modo **Arquivo**, clique em **Editar notas** (em cima do gráfico, ao lado do zoom). Cada nota
cantada vira um bloco na nota que a escala escolheu. **Arraste um bloco para cima ou para baixo** e
a voz canta outra nota naquele trecho, de semitom em semitom, como no Melodyne. Também dá para
clicar num bloco e usar as **setas** ↑ ↓. O contorno tracejado mostra onde a nota estava;
**duplo clique** ou **Delete** volta a nota para a da escala, e **Desfazer edições** volta todas.
Ctrl+Z desfaz cada arraste.

A nota editada vale mesmo fora da escala e com Flex-Tune; a velocidade da mudança segue o Retune.
As edições entram na exportação e ficam salvas no projeto. Trocar o áudio do projeto apaga as
edições, porque elas são presas ao tempo do áudio. Ao vivo (microfone) não há o que editar.

### Qualidade do coro e do Formant

O Formant e o Harmonizador têm dois motores, escolhidos sozinhos:

- **Ao vivo (microfone):** PSOLA, que atrasa pouco. Cada voz do coro tem o timbre um pouco
  diferente e uma afinação que oscila devagar (±4 cents), para soar como cantores diferentes.
- **Arquivo e exportação:** [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/),
  que muda a altura no domínio da frequência e preserva o timbre de cada voz do coro (o PSOLA
  sofre mais nas vozes graves e em Formant alto). Ele soma 0,12 s de atraso, compensado no beat,
  no synth e no corte da exportação, então nada sai desalinhado. A correção de afinação continua
  a mesma nos dois.

### Limpeza (painel de efeitos)

- **Noise gate**: silencia o que fica abaixo do limiar, para o ruído de fundo (ventilador, chiado)
  sumir entre as frases. Abre em 1 ms quando você canta e fecha devagar (150 ms) depois que a voz
  para. Suba até o ruído sumir nas pausas sem cortar o fim das palavras (em geral −60 a −40 dB).
- **De-esser**: suaviza "S", "X" e "CH" estridentes. Ele compara a energia acima de 5 kHz com a do
  som inteiro e só abaixa os agudos quando quase tudo está lá em cima, então as vogais não mudam.
  30 a 50% costuma bastar; ajuda principalmente com **Brilho** ou **Presença** altos.

Os dois ficam depois do EQ e antes da saturação e não somam atraso.

### Reverb (painel de efeitos)

O reverb da voz é algorítmico: reflexões iniciais que dependem do tamanho da sala, difusão e uma
cauda de 8 linhas realimentadas que oscilam devagar (soa vivo, sem eco metálico). **Tamanho** é o
tempo para a cauda cair 60 dB; **Escurecer** faz os agudos sumirem antes dos graves;
**Pré-atraso** espera antes do ambiente começar. Mudar os controles é instantâneo.

## Como deixar a voz mais robótica (estilo Travis / T-Pain)

1. **Retune speed = 0 ms** e **Humanize = 0%**. São os dois controles que mais mudam o efeito.
2. **Mix (afinado) = 100%**.
3. **Tom e escala certos**: se a escala não bate com a batida, a voz pula para notas que soam erradas.
   Uma escala com menos notas (pentatônica) dá saltos maiores e soa ainda mais robótica.
4. Cante **com melodia**, mesmo nas partes faladas: o efeito aparece quando a voz passa de uma nota para outra.
5. Use o **A/B** (tecla B) para comparar com e sem a correção.
6. Reverb e delay altos encobrem o efeito: se só ouvir eco, baixe o **Mix** do Reverb e do Delay.

## Presets

Natural, Travis Scott, T-Pain, Future, Lil Uzi Vert, Don Toliver, Kanye West (808s), Kanye West (final de
Runaway), Imogen Heap (Hide and Seek), Instant Crush (Daft Punk) e Young Thug.

São **pontos de partida** inspirados nesses artistas, e não as configurações oficiais deles. Cada preset mostra um selo
(Com fonte / Parte com fonte / Estimativa) e um "De onde vêm esses valores?". A pesquisa completa,
com links, está em `FONTES-PRESETS.md`. Um preset não muda o tom achado pelo beat ou
pela voz. Para o delay ficar no tempo da batida, coloque o **BPM** da música.

Os seus próprios presets ficam salvos no navegador (menu de presets → **Salvar ajustes atuais como preset…**).

## Modificar música (grave, agudo e efeitos numa música pronta)

A página **Modificar música** (na barra lateral) serve para mexer numa música inteira, não só na voz.
Arraste um MP3/WAV/M4A/OGG/FLAC para a página (ou use um áudio da Biblioteca); a música abre
num editor próprio, com o player, o espectro (graves à esquerda) e os controles. O arquivo
original não muda: o botão **Exportar** gera uma cópia em WAV ou MP3.

Presets:
- **Grave estourado**: grave +14 dB em 40 Hz, compressão leve e o volume no talo com o teto
  **Estourado** (o som é cortado em 0 dB e distorce de propósito, como os remixes "bass boosted").
  Foi calibrado com a música de referência: o grave abaixo de 90 Hz fica cerca de 10,5 dB acima
  da faixa de 90 a 250 Hz e ~18 dB acima de 1 kHz, o volume fica perto de −4 LUFS e uns 30% das
  amostras encostam no teto. A calibração foi feita com músicas de trap de teste com equalização
  típica de música lançada; numa música que já vem com muito grave, abaixe o **Grave** um pouco.
- **Grave pesado limpo**: grave +11 dB em 45 Hz e o teto **Limpo** (limitador em −1 dB, inclusive
  entre amostras): grave forte sem distorcer.
- **Slowed + reverb**, **Acelerada** (nightcore), **Áudio 8D** e **Original** (sem efeitos).

Controles:
- **Grave e agudo:** Grave (−12 a +24 dB) e onde ele fica (25 a 150 Hz), Agudo e um equalizador
  de 5 faixas (60, 250, 1k, 4k e 12k Hz).
- **Volume e força:** Volume final, Compressão, Saturação e o **Teto** (Limpo ou Estourado).
- **Velocidade e tom:** Velocidade (50 a 150%; como num toca-discos, mais lento fica mais grave),
  Tom (±12 semitons) e **Manter o tom** (muda só a velocidade).
- **Espaço:** Reverb e o tamanho dele, Eco (ping-pong) com tempo e repetições, Largura do estéreo
  e 8D (o som gira em volta da cabeça) com o tempo de cada volta.

**Original / Com efeitos** (ou a tecla **B**) compara com a música sem nada. Espaço toca e pausa.
O que você ouve é o mesmo que sai no arquivo exportado (o mesmo processamento roda ao vivo e na
exportação). As músicas ficam na Biblioteca com o tipo **Música**.

## Mesa de DJ

Dois decks e um mixer, para passar de uma música para a outra sem parar o som. O botão **Como usar**
da página ensina em 4 passos, e passar o mouse em qualquer controle mostra o que ele faz.

- **Músicas:** arquivo do computador, Biblioteca ou dois exemplos feitos pelo próprio app. Até 20 minutos
  cada, porque a música inteira fica na memória.
- **Decks:** Cue, Tocar, Sync (mesma velocidade e batidas juntas), velocidade com ou sem manter o tom,
  disco para scratch (solto no meio do giro, segue no embalo; jogado para trás com a música tocando, ela toca ao contrário até o disco parar e volta na hora, na velocidade normal), **Disco BPM** (o disco passa a mudar a velocidade: uma volta = 10 BPM), Empurrar, loop (4 batidas, ½, 2×, Entrada, Saída) e 8 pads com 4 funções:
  Hot cue, Efeitos (repetir, ao contrário, eco, reverb, freio), Pular e Sons.
  O Freio para a música enquanto você segura e, ao soltar, ela continua de onde parou (com Sync ligado, já na batida do outro deck).
- **Sons:** 8 prontos (corneta, sirene, subida, impacto, trovão, águia, espada e risada; os 4 últimos são
  gravações, ver `studio/src/dj/sons/ORIGEM.md`) e 4 lugares para os seus: clique em um pad vazio e
  escolha um MP3, WAV, M4A, OGG ou FLAC de até 60 segundos. Eles valem nos dois decks e ficam na Biblioteca.
  O lápis (ao passar o mouse no pad) põe um som seu no lugar de um dos prontos.
- **BeatSync** (no mixer): um clique põe as duas músicas no mesmo BPM, com as batidas juntas. Muda a que está parada ou mais
  baixa; se uma tiver perto do dobro do BPM da outra, fica no dobro exato, para não deformar o som.
- **Mixer:** ganho, agudo, médio, grave, filtro e volume por canal, **Cortar** (tira e devolve o volume na hora), crossfader, volume geral, microfone,
  **Troca o grave sozinho** e **Filtro com eco**.
- **Efeitos no ritmo:** Eco, Delay, Reverb e Flanger no tempo da batida, e **Sair com eco**.
- **Acapella** e **Instrumental** em cada deck: uma IA (Demucs, `htdemucs`) separa a voz da música, no próprio
  computador. Na primeira vez a mesa pergunta e baixa a IA (180 MB, do Hugging Face, versão fixa e conferida por
  SHA-256). Uma música por vez, até 10 minutos, guardada no navegador; pede de 3 a 5 GB de memória. Usa a placa
  de vídeo quando dá; senão, até 4 núcleos do processador (sobra um para o som), o que exige o `sw.js` (põe os
  cabeçalhos que o GitHub Pages não deixa configurar). O motor da IA é o ONNX Runtime Web (MIT), em `js/vendor/ort/`.
- **Gravar mixagem** guarda na Biblioteca tudo que sai da mesa (até 30 minutos).
- **Teclado** (deck 1 e deck 2; a tecla aparece em cada botão): Q e O = Cue, W e P = Tocar, E e I = loop de 4 batidas, R e U = loop ½,
  T e Y = loop 2×, S e L = Cortar, A e J = Entrada, D e K = Saída, F e H = Sync, B = ligar o efeito, G = sair com eco, 5 = BeatSync,
  1 a 4 e 7 a 0 = pads de cima (com Shift, os de baixo); na aba Sons, Z X C V e N M , . = fileira do meio.

O BPM e as batidas são achados sozinhos ao carregar a música, supondo velocidade constante. Se os números
da onda não caírem junto com o som, use **Ajustar batida** (ou clique no BPM). Os ajustes e os hot cues
ficam guardados com a música. Falta em relação a uma mesa de verdade: ouvir um deck só no fone antes de
soltar no som, que precisa de uma segunda saída de áudio.

## Exportação e gravações

O botão **Exportar** do editor gera o arquivo processado:
- **WAV**: sem perda de qualidade (bom para mixar).
- **MP3**: 320 kbps, cerca de 4 vezes menor (bom para mandar para alguém).

Dá para exportar com ou sem os efeitos e com a cauda do reverb. Durante a exportação, o botão
**Cancelar exportação** (ou fechar a janela) para o trabalho na hora, sem baixar nada. Se a mistura (voz, synth e beat)
passar de 0 dBFS, o arquivo inteiro é abaixado até o pico ficar em −0,3 dB. Cada exportação fica na
**Biblioteca → Exportações**, de onde pode ser ouvida ou baixada de novo.

As gravações do microfone são salvas sem efeito (a voz crua), então dá para mudar o preset
depois e exportar de novo.

## Atraso (latência)

O atraso entre cantar e se ouvir aparece na barra do microfone ("Atraso … ms"); passe o mouse
para ver de onde vem cada parte. Ele tem duas partes:

- **Auto-Tune:** depende da **faixa da voz** escolhida no painel (Grave ~36 ms, Média ~25 ms,
  Aguda ~17 ms). O algoritmo precisa ouvir uns 2,5 ciclos da nota mais grave antes de corrigir,
  então quanto mais aguda a faixa, menor o atraso. Notas abaixo da faixa passam sem correção:
  escolha a mais aguda que ainda pega as suas notas mais graves.
- **Navegador e placa de som:** em geral 15 a 30 ms. Para reduzir:
  - use **fone com fio**: fone Bluetooth soma 100 a 300 ms e é a causa mais comum de atraso grande;
  - feche outros programas de áudio e abas que tocam som;
  - com interface de áudio, escolha um buffer pequeno (64 ou 128) no driver dela.

A gravação e a exportação não são afetadas: saem com tudo alinhado. No modo arquivo o
Auto-Tune atrasa mais 0,12 s (o motor de alta qualidade do coro e do Formant), o que não
importa ali: o beat e as faixas são atrasados junto.

## Arquivos

```
studio/                código-fonte da interface (React + TypeScript)
  src/engine/          ligação com o motor de áudio (tempo real e processamento offline)
  src/editor/          editor: forma de onda, curva de pitch, transporte, controles, synth
  src/pages/           Auto-Tune (Home), Synths, Projetos, Música, Biblioteca
  src/dj/              mesa de DJ: página, estado e mixer (dj.ts), ondas (draw.ts), sons e exemplos (sounds.ts)
  src/music/           editor da seção Música (player, espectro, controles, exportação)
  src/components/      botões, knobs, sliders, modais, barra lateral
  src/styles/          CSS
  src/assets/fontes/   Source Sans Pro (Source Sans 3, licença OFL)
index.html, assets/    versão compilada (gerada por `npm run build`; não editar à mão)
js/dsp-worklet.js      DSP: detecção de pitch (YIN) + correção (PSOLA), o synth (Moog) e os efeitos da seção Música, roda no AudioWorklet
js/dj-worklet.js       motor da mesa de DJ (dois decks: cue, loop, velocidade, scratch, sincronia) no AudioWorklet
js/effects.js          cadeia de efeitos (Web Audio); gate, de-esser e reverb rodam no AudioWorklet (dsp-worklet.js)
js/music.js            escalas, nomes de nota, detecção de tom (Krumhansl), andamento e grade de batidas
js/presets.js          presets
js/wav.js, js/mp3.js   exportação WAV e MP3
js/vendor/lame.min.js  codificador MP3 lamejs (LGPL-3.0), baixado só ao exportar em MP3
js/vendor/signalsmith-stretch.js  pitch shift de alta qualidade (MIT), roda dentro do AudioWorklet
tests/                 testes automáticos
```

## Desenvolvimento

```
npm install
npm run dev          # servidor de desenvolvimento com recarga automática
npm run build        # verifica os tipos e gera index.html + assets/ na raiz
npm test             # 340 testes do DSP (precisão, escala, retune, flex-tune, vibrato, notas editadas, formant, harmonizador, coro pelo teclado, distorção, synth, poli, arpejador, efeitos do synth, alta qualidade, reverb, gate, de-esser, nível, CPU)
npm test             # + 29 testes de robustez: limite de 4 GB do WAV, WAV mono, MP3 longo, caminhos do servidor de desenvolvimento
npm test             # + 34 testes da seção Música: grave, agudo, EQ, tom, saturação, compressor, 8D, eco, limitador, estourado
npm test             # + 76 da mesa de DJ: velocidade, cue, loop, efeitos dos pads, scratch, sincronia, grade de batidas
npm run test:e2e     # 160 verificações no Chromium com microfone simulado (precisa do Playwright)
                     # + 67 de robustez: falta de espaço, cópia de segurança, histórico, AudioContext, microfone,
                     #   ganho de entrada, volume do fone, duas abas, cancelar exportação
                     # + 43 da seção Música: importar, presets, tocar, comparar, exportar WAV/MP3, cancelar
                     # + 46 contra perda de áudio e de peso: sair sem salvar, gravação interrompida, lista de projetos
                     #   ilegível, excluir o projeto aberto, desfazer, exemplo sem arquivo, endereço quebrado,
                     #   microfone desconectado, análise com erro, MP3 sob demanda, gravação mono, memória
                     # + 98 do menu, da página Synths e da mesa de DJ (incluindo as trocas de dois tutoriais, passo a passo)
```

Depois de mudar algo em `studio/`, rode `npm run build` e envie também `index.html` e `assets/`:
é essa versão compilada que o GitHub Pages publica.

## Navegadores

Testado no Chromium (base do Chrome e do Edge), em computador, tablet e celular.
Firefox e Safari recentes suportam as mesmas APIs, mas não foram testados.

## Créditos

A exportação MP3 usa o [lamejs](https://github.com/zhuker/lamejs), uma versão em JavaScript do
[LAME](https://lame.sourceforge.io/), sob a licença LGPL-3.0 (ver `js/vendor/LAMEJS-LICENSE.txt`).

O coro e o Formant do modo arquivo usam o [Signalsmith Stretch](https://signalsmith-audio.co.uk/code/stretch/)
de Geraint Luff, sob a licença MIT (texto no começo de `js/vendor/signalsmith-stretch.js`).

O visual aproveita ideias de quatro coleções de componentes, reescritas em CSS e React próprios (nenhuma
biblioteca foi instalada), com as cores do YouTune:
[affectUI](https://www.affectui.com/components), de Florian Höller, licença MIT (pílula que desliza nas opções, cartões);
[transitions.dev](https://transitions.dev/), de Jakub Antalik (tempos e curvas das animações, menus, janelas, avisos, troca de ícones).
[Arc UI](https://uiarc.dev/components) e [Kobra](https://kobra.systems/) serviram de referência visual, sem uso de código.
