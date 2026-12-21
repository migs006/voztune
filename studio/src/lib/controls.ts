import type { TuneSettings } from './types';

export type NumKey = { [K in keyof TuneSettings]-?: TuneSettings[K] extends number ? K : never }[keyof TuneSettings];

export interface ControlDef {
  label: string;
  short?: string;          // rótulo curto para knobs
  min: number;
  max: number;
  step: number;
  fmt: (v: number) => string;
  help: string;
  bipolar?: boolean;       // arco a partir do centro
}

const signed = (v: number, unit: string) => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(v) + unit;

export const CONTROLS: Partial<Record<NumKey | 'volume' | 'inputGain' | 'monitorVol', ControlDef>> = {
  retune: {
    label: 'Retune Speed', short: 'Retune', min: 0, max: 400, step: 1,
    fmt: (v) => (v === 0 ? '0 ms' : v + ' ms'),
    help: 'Velocidade com que a voz é puxada para a nota certa. Em 0 ms a correção é instantânea e a voz fica robótica (efeito T-Pain, Travis Scott). Acima de 50 ms a correção fica disfarçada e natural.',
  },
  humanize: {
    label: 'Humanize', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Deixa as notas longas mais naturais sem soltar as rápidas: em notas sustentadas a correção fica mais lenta e o vibrato passa. Em 0% tudo fica travado.',
  },
  flex: {
    label: 'Flex-Tune', short: 'Flex-Tune', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : v + '%'),
    help: 'Só corrige quando você já chega perto da nota. Deslizes, gemidos e ornamentos longe da nota passam do jeito que você cantou. Em 0 a correção vale para tudo.',
  },
  transpose: {
    label: 'Pitch', min: -12, max: 12, step: 1, fmt: (v) => signed(v, ' st'), bipolar: true,
    help: 'Muda a nota da voz inteira, em semitons. +12 é uma oitava acima, −12 uma oitava abaixo. Com Formant em 0, a voz muda de altura mas continua parecendo você.',
  },
  formant: {
    label: 'Formant', min: -5, max: 5, step: 0.5, fmt: (v) => signed(v, ' st'), bipolar: true,
    help: 'Muda o timbre (a "cara" da voz) sem mudar a nota. Em 0 a voz preserva as características originais. Para cima soa mais fina e jovem, para baixo mais grossa e pesada.',
  },
  mix: {
    label: 'Mix', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Quanto da voz afinada você ouve. 100% é só a voz corrigida; 50% mistura metade afinada e metade original.',
  },
  octave: {
    label: 'Oitava abaixo', short: 'Oitava −1', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligada' : v + '%'),
    help: 'Acrescenta uma segunda voz sua cantando uma oitava abaixo. Deixa o vocal grave e encorpado, como no 808s & Heartbreak.',
  },
  dist: {
    label: 'Distorção', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligada' : v + '%'),
    help: 'Distorce a voz já afinada, como no final de Runaway. Escolha o estilo ao lado: Leve aquece, Rádio deixa com cara de megafone e Fuzz transforma a voz numa guitarra distorcida. O volume continua o mesmo.',
  },
  harm: {
    label: 'Harmonizador', short: 'Coro', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : v + '%'),
    help: 'Volume das cópias da sua voz cantando as outras notas do acorde, como em Hide and Seek da Imogen Heap. Nos modos Terça, Acorde e Coral as notas saem da escala escolhida; no modo Teclado, das teclas que você segura.',
  },
  vibDepth: {
    label: 'Vibrato', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : '±' + v + ' cents'),
    help: 'Cria vibrato nas notas longas, como o "Create Vibrato" do Auto-Tune: a nota já corrigida oscila para cima e para baixo. 20 a 40 cents soa natural; 100 cents é meio tom para cada lado. Funciona melhor com Retune rápido, que tira o vibrato original.',
  },
  vibRate: {
    label: 'Velocidade do vibrato', short: 'Velocidade', min: 3, max: 9, step: 0.1,
    fmt: (v) => v.toFixed(1).replace('.', ',') + ' Hz',
    help: 'Quantas vezes por segundo a nota sobe e desce. Cantores costumam ficar entre 5 e 6,5 Hz; mais rápido soa nervoso, mais lento soa como ópera.',
  },
  vibDelay: {
    label: 'Atraso do vibrato', short: 'Atraso', min: 0, max: 1000, step: 10, fmt: (v) => v + ' ms',
    help: 'Quanto tempo depois do início da nota o vibrato começa. Notas mais curtas que isso ficam retas, como um cantor faz.',
  },
  hp: {
    label: 'Corta graves', min: 20, max: 400, step: 1, fmt: (v) => v + ' Hz',
    help: 'Remove o grave abafado e ruídos baixos (sopro, vibração da mesa). Entre 80 e 120 Hz costuma ficar bom.',
  },
  body: {
    label: 'Corpo', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'), bipolar: true,
    help: 'Para cima: voz mais cheia e grossa. Para baixo: voz mais leve.',
  },
  presence: {
    label: 'Presença', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'), bipolar: true,
    help: 'Para cima: voz mais na frente e inteligível. Exagerar deixa estridente.',
  },
  air: {
    label: 'Brilho', min: -12, max: 12, step: 0.5, fmt: (v) => signed(v, ' dB'), bipolar: true,
    help: 'Para cima: voz mais aberta e brilhante, com mais respiração audível.',
  },
  lp: {
    label: 'Corta agudos', min: 2000, max: 20000, step: 100,
    fmt: (v) => (v >= 20000 ? 'desligado' : (v / 1000).toFixed(1).replace('.', ',') + ' kHz'),
    help: 'Valores baixos abafam a voz, como rádio antigo ou telefone. No máximo não corta nada.',
  },
  drive: {
    label: 'Saturação', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Suja a voz e deixa mais agressiva. Um pouco já faz diferença.',
  },
  gate: {
    label: 'Noise gate', short: 'Gate', min: -80, max: -20, step: 1,
    fmt: (v) => (v <= -80 ? 'desligado' : '−' + Math.abs(v) + ' dB'),
    help: 'Silencia o ruído de fundo (ventilador, chiado, barulho da rua) entre as frases. Tudo abaixo deste volume é cortado. Suba até o ruído sumir nas pausas, sem cortar o fim das palavras: em geral entre −60 e −40 dB.',
  },
  deess: {
    label: 'De-esser', min: 0, max: 100, step: 1, fmt: (v) => (v === 0 ? 'desligado' : v + '%'),
    help: 'Suaviza os "S", "X" e "CH" que ficam estridentes, principalmente com Brilho ou Presença altos. Só age nesses sons; as vogais não mudam. 30 a 50% costuma bastar.',
  },
  dblAmount: {
    label: 'Dobra', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Cria cópias da voz cantando junto, como se você tivesse gravado várias vezes. Deixa o vocal largo.',
  },
  dblDetune: {
    label: 'Desafinação', short: 'Desafinar', min: 0, max: 30, step: 1, fmt: (v) => v + ' cents',
    help: 'Quanto as cópias ficam levemente fora do tom. Mais = efeito de coro mais forte.',
  },
  dblWidth: {
    label: 'Abertura', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Espalha as cópias entre esquerda e direita. 0 deixa tudo no centro.',
  },
  delayFb: {
    label: 'Repetições', min: 0, max: 85, step: 1, fmt: (v) => v + '%',
    help: 'Quantas vezes o eco se repete. Pouco: um eco só. Muito: ecos sumindo devagar.',
  },
  delayTone: {
    label: 'Tom do eco', min: 1000, max: 12000, step: 100, fmt: (v) => (v / 1000).toFixed(1).replace('.', ',') + ' kHz',
    help: 'Valores baixos deixam o eco mais escuro e no fundo, sem brigar com a voz.',
  },
  delayMix: {
    label: 'Volume do eco', short: 'Volume', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Volume do delay. Em 0 não há eco.',
  },
  revSize: {
    label: 'Tamanho', min: 0.3, max: 8, step: 0.1, fmt: (v) => v.toFixed(1).replace('.', ',') + ' s',
    help: 'Tamanho do ambiente: pequeno é um quarto, grande é um galpão ou igreja.',
  },
  revDamp: {
    label: 'Escurecer', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: 'Deixa a cauda do reverb mais suave e escura.',
  },
  revPredelay: {
    label: 'Pré-atraso', min: 0, max: 200, step: 1, fmt: (v) => v + ' ms',
    help: 'Espera antes do ambiente começar. Mantém a voz clara na frente.',
  },
  revMix: {
    label: 'Volume do reverb', short: 'Volume', min: 0, max: 100, step: 1, fmt: (v) => v + '%',
    help: '0 deixa a voz seca, colada no ouvido. Mais deixa a voz distante, num salão.',
  },
  volume: {
    label: 'Volume', min: -40, max: 6, step: 0.5, fmt: (v) => (v <= -40 ? 'mudo' : signed(v, ' dB')),
    help: 'Volume do que você ouve agora. Não altera o arquivo exportado.',
  },
  monitorVol: {
    label: 'Volume do fone', min: -40, max: 12, step: 0.5, fmt: (v) => (v <= -40 ? 'mudo' : signed(v, ' dB')),
    help: 'Quão alto você ouve a própria voz no fone enquanto canta. Não muda a gravação nem o que vai para chamadas.',
  },
  inputGain: {
    label: 'Ganho do microfone', min: -12, max: 24, step: 1, fmt: (v) => signed(v, ' dB'),
    help: 'Ajuste até o medidor de entrada ficar verde quando você canta. Se ficar vermelho, abaixe.',
  },
};

export const INFO = {
  distStyle: 'Distorção da voz: Leve (válvula) aquece sem rasgar; Rádio corta graves e agudos e satura forte, como megafone ou telefone; Fuzz é a voz virando guitarra distorcida, como no final de Runaway. O volume fica igual ao da voz sem distorção.',
  harmMode: 'Harmonizador: cópias da sua própria voz em outras notas. Terça, Acorde e Coral montam o acorde pela escala a partir da nota cantada (usam o tom da música). Teclado faz como a Imogen Heap em Hide and Seek: você toca o acorde no teclado (até 4 notas) e as vozes vão exatamente para essas notas, então o acorde pode mudar mesmo com você segurando a mesma nota. Crush (Instant Crush) imita o refrão da música do Daft Punk: 4 vozes que andam sozinhas com a sua (grave nos acordes, terça abaixo, nota parada e uma voz que raspa em cima).',
  key: 'Tom é o grupo de notas da música: a voz só é puxada para elas. O app acha o tom sozinho, pelo beat ou pela sua voz. Se a voz for para notas estranhas, clique em "Tentar outro tom".',
  voiceRange: 'Faixa da voz: a nota mais grave que o Auto-Tune acompanha. Quanto mais aguda a faixa, menor o atraso ao vivo: Grave ~36 ms, Média ~25 ms, Aguda ~17 ms (só do Auto-Tune). Notas abaixo da faixa passam sem correção. Escolha a mais aguda que ainda pega as suas notas mais graves.',
  scale: 'Escala: quais notas são permitidas. Na dúvida, Cromática corrige para qualquer semitom; Maior e Menor soam mais musicais quando o tom está certo.',
  power: 'Liga e desliga só o Auto-Tune. Os efeitos continuam.',
  fxPower: 'Liga e desliga a cadeia de efeitos (timbre, limpeza, dobra, eco e reverb).',
  compare: 'Alterna entre a voz original e a processada para comparar (atalho: B).',
  preset: 'Pontos de partida prontos. Depois de escolher, ajuste os controles à vontade.',
  graph: 'Linha cinza: a nota que você cantou. Linha colorida: a nota depois do Auto-Tune. As faixas claras são as notas da escala.',
  idle: 'Passe o mouse sobre um controle para ver o que ele faz.',
};

export const TUNER_KEYS: NumKey[] = ['retune', 'humanize', 'flex', 'transpose', 'formant', 'mix', 'octave', 'harm', 'dist', 'vibDepth', 'vibRate', 'vibDelay'];
