# VozTune: autotune ao vivo no navegador

Recebe o áudio do microfone, corrige a afinação em tempo real e aplica a cadeia de
efeitos (EQ, saturação, dobra de voz, delay e reverb). Tem presets de estilo
inspirados em rappers e grava em WAV.

## Como abrir

**Jeito mais simples:** dê dois cliques no `index.html` para abrir no **Chrome** ou no **Edge**.

**Com servidor local (opcional):** rode `iniciar-windows.bat` ou `iniciar-mac-linux.sh`.
Precisa do Python instalado. O app abre em http://localhost:8000.

Depois:
1. Clique em **Ligar microfone** e permita o acesso.
2. **Ponha fone de ouvido** e ative **Ouvir**. Sem fone, o som da caixa volta para o
   microfone e dá microfonia.
3. Ajuste o **Ganho de entrada** até o medidor ficar verde quando você canta (entre −30 e −10 dB).
4. Escolha o **Tom** e a **Escala** da música, ou clique em **Detectar tom** e cante a melodia por 10 s.
5. Escolha um estilo e ajuste o que quiser. Duplo clique num controle volta ao valor do preset.

## Controles de afinação

| Controle | O que faz |
|---|---|
| Retune speed | Velocidade com que a voz é puxada para a nota. **0 ms = efeito robótico** (T-Pain). 50 a 150 ms soa natural. |
| Humanize | Deixa a correção mais lenta em notas longas, preservando o vibrato. |
| Mix | Proporção entre voz afinada e voz original. |
| Notas (teclado) | Clique para ligar/desligar notas e montar uma escala personalizada. |
| Transpor | Muda a altura em semitons (±12 = uma oitava). |
| Formant | Muda o timbre (mais grosso ou mais fino) sem mudar a nota. |
| Voz uma oitava abaixo | Soma uma segunda voz sua, uma oitava mais grave (efeito do 808s). |
| Bypass | Desliga só a correção; os efeitos continuam. |

## Como deixar a voz mais robótica (estilo Travis / T-Pain)

1. **Retune speed = 0 ms** e **Humanize = 0%**. São os dois controles que mais mudam o efeito.
2. **Mix (afinado) = 100%**.
3. **Tom e escala certos**: se a escala não bate com a batida, a voz pula para notas que soam erradas.
   Uma escala com menos notas (pentatônica) dá saltos maiores e soa ainda mais robótica.
4. Cante **com melodia**, mesmo nas partes faladas: o efeito aparece quando a voz passa de uma nota para outra.
5. Use o **Bypass** para comparar com e sem a correção.
6. Reverb e delay altos encobrem o efeito: se só ouvir eco, baixe o **Mix** do Reverb e do Delay.

## Presets

Natural, Travis Scott, T-Pain, Future, Lil Uzi Vert, Don Toliver, Kanye West (808s) e Young Thug.

São **pontos de partida** inspirados nesses artistas, e não as configurações oficiais deles. Cada card tem um selo
(Com fonte / Parte com fonte / Estimativa) e um "De onde vieram esses valores?". A pesquisa completa,
com links, está em `FONTES-PRESETS.md`. Um preset não muda o tom nem a escala, porque eles dependem
da música. Para o delay ficar no tempo da batida, coloque o **BPM** da música.

Os seus próprios presets ficam salvos no navegador (**Salvar atual…**).

## Gravações

Clique em **Gravar**, cante e clique de novo para parar. Cada gravação tem dois botões:
- **Baixar WAV**: sem perda de qualidade (bom para mixar).
- **Baixar MP3**: 320 kbps, arquivo cerca de 4 vezes menor (bom para mandar para alguém).
  O MP3 é gerado na hora do clique, e o botão mostra o progresso. Uma gravação de 3 minutos
  leva uns 10 segundos.

As gravações ficam só na página: baixe antes de fechar ou recarregar.

## Latência

O autotune adiciona cerca de 40 ms (necessário para detectar notas graves, a partir de 70 Hz).
Somando placa de som e navegador, o atraso total fica perto de 50 a 70 ms, e o valor aparece na tela.
Dá para monitorar cantando, mas é mais do que um plugin de hardware. Para reduzir:
- feche outros programas de áudio;
- se usar interface de áudio, escolha um buffer pequeno no driver dela;
- a gravação em WAV não é afetada: ela sai com tudo alinhado.

## Arquivos

```
index.html            interface
css/style.css         visual
js/dsp-worklet.js     DSP: detecção de pitch (YIN) + correção (PSOLA), roda no AudioWorklet
js/effects.js         cadeia de efeitos (Web Audio)
js/music.js           escalas, nomes de nota, detecção de tom (Krumhansl)
js/presets.js         presets
js/wav.js             exportação WAV
js/mp3.js             exportação MP3
js/vendor/lame.min.js codificador MP3 lamejs (LGPL-3.0)
js/app.js             interface e ligação de tudo
tests/                testes automáticos
```

## Testes

```
node tests/dsp.test.js     # 72 testes do DSP (precisão, escala, retune, formant, nível, CPU)
npm run test:e2e           # teste no Chromium com microfone simulado (precisa do Playwright)
```

## Navegadores

Testado no Chromium (base do Chrome e do Edge), abrindo pelo arquivo e por localhost.
Firefox e Safari recentes suportam as mesmas APIs, mas não foram testados.

## Créditos

A exportação MP3 usa o [lamejs](https://github.com/zhuker/lamejs), uma versão em JavaScript do
[LAME](https://lame.sourceforge.io/), sob a licença LGPL-3.0 (ver `js/vendor/LAMEJS-LICENSE.txt`).
