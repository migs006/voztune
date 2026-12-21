/*
 * Predefinições.
 *
 * Os presets de artistas são APROXIMAÇÕES de timbre, feitas a partir de como
 * esses vocais costumam soar nas gravações (correção rápida/lenta, ambiência,
 * eco, dobras). Não são configurações oficiais de nenhum artista ou engenheiro.
 *
 * Tom e escala não fazem parte do preset: o app acha o tom sozinho, pelo beat ou pela voz
 * (studio/src/lib/autokey.ts). songKey é só o palpite inicial de um preset feito em cima de
 * uma música, usado enquanto ainda não há beat nem voz para ouvir.
 */
'use strict';

const DEFAULT_SETTINGS = {
  // Afinação
  retune: 40,        // ms (0 = robótico)
  humanize: 20,      // %
  mix: 100,          // % de sinal afinado
  // Voz
  transpose: 0,      // semitons
  formant: 0,        // semitons
  octave: 0,         // % camada uma oitava abaixo
  harm: 0,           // % vozes do harmonizador (coro em acorde)
  harmMode: 2,       // vozes: 0 terça, 1 acorde, 2 coral, 3 teclado, 4 Instant Crush
  dist: 0,           // % distorção da voz
  distStyle: 2,      // estilo: 0 leve (válvula), 1 rádio, 2 fuzz (guitarra)
  // Vibrato criado (somado à nota corrigida)
  vibDepth: 0,       // cents de pico (0 = desligado)
  vibRate: 5.5,      // Hz
  vibDelay: 300,     // ms depois do início da nota
  // Timbre
  hp: 80,            // Hz (corta graves)
  body: 0,           // dB (200 Hz)
  presence: 0,       // dB (3,5 kHz)
  air: 0,            // dB (10 kHz)
  lp: 20000,         // Hz (corta agudos)
  drive: 0,          // % saturação
  // Limpeza
  gate: -80,         // dB, limiar do noise gate (−80 = desligado)
  deess: 0,          // % de-esser
  // Dobra de voz
  dblAmount: 0,      // %
  dblDetune: 10,     // cents
  dblWidth: 70,      // %
  // Delay
  delayDiv: '1/8',
  delayFb: 25,       // %
  delayTone: 5000,   // Hz
  delayMix: 0,       // %
  // Reverb
  revSize: 1.2,      // s
  revDamp: 50,       // %
  revPredelay: 20,   // ms
  revMix: 8,         // %
};

/*
 * Cada preset diz de onde vieram os valores:
 *   basis: 'fonte'      -> o ponto principal (correção) vem de engenheiro/fabricante
 *          'parcial'    -> parte tem fonte, o resto é estimativa
 *          'estimativa' -> não há fonte primária pública
 *   sourced: o que exatamente tem fonte (o resto do preset é estimativa minha)
 * Detalhes e links em FONTES-PRESETS.md.
 */
const FACTORY_PRESETS = [
  {
    id: 'natural', short: 'só corrige', name: 'Natural', desc: 'Correção leve e transparente, quase imperceptível.',
    basis: 'fonte',
    sourced: 'Retune lento e Humanize alto para correção natural (recomendação da Antares).',
    sources: [{ label: 'Antares: guia de afinação', url: 'https://antarestech.com/community/pitch-correction-the-complete-guide-to-tuning-vocals' }],
    settings: { retune: 80, humanize: 45, revMix: 5, revSize: 1.0, revPredelay: 15 },
  },
  {
    id: 'travis', short: 'robô com eco', name: 'Travis Scott', desc: 'Autotune travado, saturado, dobras largas, eco no tempo e reverb grande e escuro.',
    basis: 'parcial',
    sourced: 'Nenhum engenheiro publicou as configurações dele. Medi o acapella de STARGAZING: nos versos a nota pula para o alvo sem transição (retune 0), nos refrões 67% do tempo fica a menos de 10 cents da nota, sem oitava abaixo e com graves cortados. Isso bate com retune 0 e humanize 0. Os guias também indicam delay de 1/4. O reverb grande (3,5 s, 26%) é o da primeira versão do preset, mantido a pedido; nos efeitos dá para trocar por Sala ou Médio. Largura medida na voz separada da prévia oficial de STARGAZING: o lado do estéreo fica 12,5 dB abaixo do centro, e o preset abria bem mais (−7,6 dB); a dobra caiu de 45% para 20%, o que dá −12,2 dB com o mesmo reverb.',
    sources: [
      { label: 'VocalPresets: Travis Scott', url: 'https://vocalpresets.com/blog/travis-scott-vocal-chain' },
      { label: 'Onloopin: Travis Scott', url: 'https://onloopin.com/blog/how-to-sound-like-travis-scott' },
      { label: 'STARGAZING (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/stargazing/1421658111?i=1421658117' },
    ],
    settings: {
      retune: 0, humanize: 0,
      hp: 120, body: -1, presence: 3, air: 2, lp: 14000, drive: 28,
      dblAmount: 20, dblDetune: 12, dblWidth: 85,
      delayDiv: '1/4', delayFb: 30, delayTone: 3500, delayMix: 18,
      revSize: 3.5, revDamp: 70, revPredelay: 30, revMix: 26,
    },
  },
  {
    id: 'tpain', short: 'robô clássico', name: 'T-Pain', desc: 'O efeito robótico clássico, com a voz limpa e brilhante.',
    basis: 'fonte',
    sourced: 'Retune 0 é o "efeito Auto-Tune" segundo o próprio manual da Antares, e é o ajuste associado ao T-Pain. EQ e ambiência são estimativa.',
    sources: [
      { label: 'MusicRadar: o efeito T-Pain', url: 'https://www.musicradar.com/computermusic/the-t-pain-auto-tune-effect-explained-once-and-for-all-246132' },
      { label: 'Cipher Magazine', url: 'https://ciphermagazine.wordpress.com/2010/12/20/the-age-of-auto-tune/' },
    ],
    settings: {
      retune: 0, humanize: 0,
      hp: 100, presence: 2, air: 3,
      dblAmount: 15, dblDetune: 6, dblWidth: 60,
      delayDiv: '1/4', delayFb: 20, delayTone: 6000, delayMix: 10,
      revSize: 1.0, revDamp: 40, revPredelay: 15, revMix: 6,
    },
  },
  {
    id: 'future', short: 'grossa e escura', name: 'Future', desc: 'Autotune pesado, voz grave e escura, eco de 1/4 e só um toque de reverb.',
    basis: 'parcial',
    sourced: 'O engenheiro dele (Seth Firkins) disse que retune abaixo de ~15 já soa robótico, e que Future grava ouvindo Auto-Tune + delay de 1/4 + reverb. À Sound On Sound ele contou que o reverb era o D-Verb padrão do Pro Tools, sala comum, mix de 12–15% e pre-delay de 12 ms (usei 13%). Largura medida na voz separada das prévias oficiais de Mask Off e Draco: a voz dele é quase mono (o lado do estéreo fica 22 dB abaixo do centro nas duas), e o preset abria muito mais (−12 dB). Tirei a dobra e baixei o eco de 22% para 13%, o que dá −22 dB com o reverb de 13% da fonte. O resto é estimativa.',
    sources: [
      { label: 'Complex: Seth Firkins', url: 'https://www.complex.com/music/a/kyle-kramer/the-t-pain-efffect-how-auto-tune-ruined-music-and-saved-hip-hop' },
      { label: 'Paste: Auto-Tune', url: 'https://www.pastemagazine.com/music/scene-report/finding-your-voice-through-auto-tune' },
      { label: 'Red Bull Music Academy', url: 'https://daily.redbullmusicacademy.com/2017/08/seth-firkins-interview/' },
      { label: 'Sound On Sound: Inside Track Future', url: 'https://www.soundonsound.com/techniques/inside-track-future-draco' },
      { label: 'Mask Off (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/mask-off/1205690332?i=1205690479' },
      { label: 'Draco (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/draco/1205690332?i=1205690474' },
    ],
    settings: {
      retune: 10, humanize: 0, formant: -1,
      hp: 90, body: 2, presence: 1, air: -1, lp: 11000, drive: 20,
      dblAmount: 0, dblDetune: 10, dblWidth: 70,
      delayDiv: '1/4', delayFb: 35, delayTone: 3000, delayMix: 13,
      revSize: 1.2, revDamp: 50, revPredelay: 12, revMix: 13,
    },
  },
  {
    id: 'uzi', short: 'fina e brilhante', name: 'Lil Uzi Vert', desc: 'Correção rápida, voz alta e na frente, brilhante.',
    basis: 'parcial',
    sourced: 'A engenheira dele (Kesha Lee) contou à Sound On Sound que o retune começava em 20 e, a pedido dele, hoje fica entre 5 e 12, com o Auto-Tune sempre em 1º lugar e a voz bem na frente. Usei 8. Largura medida na voz separada das prévias oficiais de XO Tour Llif3 e 20 Min: o lado do estéreo fica 14 a 17 dB abaixo do centro, e o preset abria mais (−9 dB); a dobra caiu de 35% para 15% (−15,4 dB). O resto é estimativa.',
    sources: [
      { label: 'Sound On Sound: Inside Track Lil Uzi Vert', url: 'https://www.soundonsound.com/techniques/inside-track-lil-uzi-vert' },
      { label: 'XO Tour Llif3 (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/xo-tour-llif3/1274598012?i=1274598339' },
      { label: '20 Min (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/20-min/1313342534?i=1313343143' },
    ],
    settings: {
      retune: 8, humanize: 0, formant: 1,
      hp: 130, body: -2, presence: 3, air: 5, drive: 10,
      dblAmount: 15, dblDetune: 14, dblWidth: 90,
      delayDiv: '1/8', delayFb: 25, delayTone: 6000, delayMix: 12,
      revSize: 1.0, revDamp: 35, revPredelay: 15, revMix: 7,
    },
  },
  {
    id: 'don', short: 'suave', name: 'Don Toliver', desc: 'Suave e melódico, correção mais natural, ambiência vinda do eco.',
    basis: 'estimativa',
    sourced: 'Não há configurações publicadas. Um relato da turnê dele cita reverb do álbum, um eco curto e um eco longo. Os guias sugerem delay baixo de 1/8 pontuada; o reverb de 2–3 s que eles citam não tem fonte, então usei um reverb curto e baixo.',
    sources: [{ label: 'VocalPresets: Don Toliver', url: 'https://vocalpresets.com/blog/don-toliver-vocal-chain' }],
    settings: {
      retune: 12, humanize: 30,
      hp: 100, body: 1, presence: 1, air: 2, lp: 15000, drive: 5,
      dblAmount: 30, dblDetune: 9, dblWidth: 80,
      delayDiv: '1/8D', delayFb: 35, delayTone: 3200, delayMix: 18,
      revSize: 1.8, revDamp: 55, revPredelay: 30, revMix: 12,
    },
  },
  {
    id: 'kanye808', short: 'robô seco', name: 'Kanye West (808s)', desc: 'Estilo "Heartless": Auto-Tune rápido e travado, voz seca, escura e um pouco aberta.',
    basis: 'parcial',
    sourced: 'Medido no acapella oficial de "Heartless": a voz fica a menos de 10 cents da nota em 69% do tempo e troca de nota em ~30 ms (retune 20 no VozTune); não tem voz uma oitava abaixo (−45 dB em f/2); quase sem reverb e sem eco (o som cai 40 dB em 0,5 s no fim); timbre escuro (−24 dB em 3–6 kHz). Distorção e dobra são estimativa. A música está em Si bemol menor.',
    sources: [
      { label: 'Wikipedia: Heartless (créditos e Auto-Tune)', url: 'https://en.wikipedia.org/wiki/Heartless_(Kanye_West_song)' },
      { label: 'Rolling Stone: making of 808s', url: 'https://www.rollingstone.com/music/music-features/making-of-808s-heartbreak-759011/' },
    ],
    settings: {
      retune: 20, humanize: 0, octave: 0,
      hp: 80, body: 1, presence: 0, air: -2, lp: 10000, drive: 12,
      dblAmount: 30, dblDetune: 8, dblWidth: 80,
      delayDiv: '1/4', delayFb: 20, delayTone: 3000, delayMix: 0,
      revSize: 1.0, revDamp: 60, revPredelay: 10, revMix: 4,
    },
  },
  {
    id: 'runaway', short: 'vira guitarra', name: 'Kanye West (final de Runaway)', desc: 'A voz distorcida que vira "guitarra" no final de Runaway: fuzz pesado, abafada e com uma voz grave por baixo.',
    basis: 'estimativa',
    sourced: 'Não há créditos técnicos publicados para o final de Runaway. As descrições concordam em voz com Auto-Tune muito distorcido, soando como guitarra elétrica; a mais citada fala em vocoder, e uma recriação em plugin (Splice) chega ao som com distorção e correção de afinação fazendo a maior parte, mais um pouco de vocoder. Por isso: distorção fuzz forte (80%, na aba Auto-Tune), uma voz uma oitava abaixo (25%) para dar peso, timbre abafado e correção rápida que ainda deixa os gemidos deslizarem. Valores são estimativa.',
    sources: [
      { label: 'Wikipedia: Runaway', url: 'https://en.wikipedia.org/wiki/Runaway_(Kanye_West_song)' },
      { label: 'Mixdown: análise do My Beautiful Dark Twisted Fantasy', url: 'https://mixdownmag.com.au/features/my-beautiful-dark-twisted-fantasy-a-sonic-analysis-of-kanye-wests-magnum-opus/' },
      { label: 'Splice: recriando o final de Runaway (VocalSynth 2)', url: 'https://splice.com/blog/?p=5035' },
    ],
    settings: {
      retune: 25, humanize: 0, octave: 25, dist: 80, distStyle: 2,
      hp: 150, body: 3, presence: -2, air: -8, lp: 4500, drive: 10,
      dblAmount: 40, dblDetune: 15, dblWidth: 90,
      delayDiv: '1/4', delayFb: 30, delayTone: 2500, delayMix: 12,
      revSize: 2.0, revDamp: 70, revPredelay: 20, revMix: 15,
    },
  },
  {
    id: 'imogen', short: 'coro no teclado', name: 'Imogen Heap (Hide and Seek)', desc: 'Coro de vozes suas nos acordes que você toca no teclado, todas travadas na nota, num salão grande.',
    basis: 'parcial',
    sourced: 'Hide and Seek foi feita só com a voz dela passando por um harmonizador da DigiTech (linha Vocalist): ela tocava os acordes num teclado e o aparelho criava cópias da voz em cada nota, com timbre robótico. O modelo exato não é confirmado. Por isso o preset usa o Harmonizador no modo Teclado: você segura as notas do acorde no teclado do coro (embaixo do gráfico) e cada nota vira uma cópia da sua voz, como no aparelho. Assim o acorde muda mesmo quando a melodia fica parada, que é o que acontece na música. Retune 0 deixa as vozes travadas. Reverb grande é estimativa.',
    sources: [
      { label: 'MusicRadar: Hide and Seek', url: 'https://www.musicradar.com/artists/imogen-heap-hide-and-seek' },
      { label: 'Ethan Hein: Imogen Heap e a harmonia artificial', url: 'https://ethanhein.substack.com/p/imogen-heap' },
      { label: 'Fórum Renoise: que harmonizador ela usa', url: 'https://forum.renoise.com/t/what-kind-of-harmonizer-does-imogen-heap-use/19340' },
    ],
    settings: {
      retune: 0, humanize: 0, harm: 100, harmMode: 3,
      hp: 100, body: 0, presence: 1, air: 3, lp: 16000, drive: 0,
      dblAmount: 0, dblDetune: 8, dblWidth: 70,
      delayDiv: '1/4', delayFb: 20, delayTone: 4000, delayMix: 0,
      revSize: 2.4, revDamp: 40, revPredelay: 25, revMix: 22,
    },
  },
  {
    id: 'instantcrush', short: 'cinco vozes', name: 'Instant Crush (Daft Punk)', desc: 'Sua voz robótica com mais 4 vozes que andam sozinhas: grave nos acordes, terça, nota parada e uma voz que raspa em cima.',
    basis: 'parcial',
    sourced: 'Na música, a voz do Julian Casablancas passa bastante por um vocoder (o efeito de voz robótica), por isso a correção fica em 0 e o timbre é estreito, sem graves nem agudos sobrando. As 4 vozes extras foram medidas num arranjo a cappella do refrão cantado em 5 vozes (vídeo enviado pelo usuário, no mesmo tom da prévia oficial, Si♭ menor): o mapa de notas mostrou a terça sempre dois graus da escala abaixo da melodia, uma voz parada no Si♭ quase o tempo todo, o grave nas notas de baixo dos acordes Mi♭m, Lá♭, Si♭m e Sol♭ (perto de Mi♭3 e Fá3) e uma voz em cima alternando Mi♭ e Fá. O modo Instant Crush do harmonizador escolhe o acorde pela nota que você canta, como no refrão. EQ, dobra e reverb são estimativa.',
    sources: [
      { label: 'Wikipedia: Instant Crush (voz no vocoder)', url: 'https://en.wikipedia.org/wiki/Instant_Crush' },
      { label: 'Instant Crush (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/instant-crush/617154241?i=617154362' },
    ],
    songKey: { key: 10, scale: 'minor' },
    settings: {
      retune: 0, humanize: 0, harm: 70, harmMode: 4,
      hp: 140, body: -1, presence: 3, air: 0, lp: 9500, drive: 10,
      dblAmount: 15, dblDetune: 8, dblWidth: 60,
      delayDiv: '1/8', delayFb: 20, delayTone: 4000, delayMix: 0,
      revSize: 1.3, revDamp: 50, revPredelay: 20, revMix: 12,
    },
  },
  {
    id: 'thug', short: 'solta e crua', name: 'Young Thug', desc: 'Correção que deixa as variações malucas da voz passarem, timbre cru.',
    basis: 'estimativa',
    sourced: 'O engenheiro dele (Alex Tumay) fala de usar vários Auto-Tunes e regulagens diferentes por artista, mas não publicou números para o Thug. Os guias divergem (0–30), então usei um valor no meio. Largura medida na voz separada da prévia oficial de Best Friend: o lado do estéreo fica 17 dB abaixo do centro, e o preset abria bem mais (−8,6 dB); a dobra caiu de 40% para 10% (−16,8 dB).',
    sources: [
      { label: 'Red Bull Music Academy: Alex Tumay', url: 'https://www.redbullmusicacademy.com/lectures/alex-tumay-lecture/' },
      { label: 'Best Friend (prévia oficial na Apple Music)', url: 'https://music.apple.com/us/album/best-friend/1786418944?i=1786418951' },
    ],
    settings: {
      retune: 20, humanize: 30, formant: 1,
      hp: 110, presence: 3, air: 3, drive: 15,
      dblAmount: 10, dblDetune: 15, dblWidth: 85,
      delayDiv: '1/8', delayFb: 25, delayTone: 4500, delayMix: 18,
      revSize: 1.0, revDamp: 45, revPredelay: 15, revMix: 8,
    },
  },
];

/** Preset completo = padrão + valores do preset. */
function presetSettings(preset) {
  return Object.assign({}, DEFAULT_SETTINGS, preset.settings);
}

const DELAY_DIVISIONS = {
  '1/2':  { label: '1/2', beats: 2 },
  '1/4D': { label: '1/4 pontuada', beats: 1.5 },
  '1/4':  { label: '1/4', beats: 1 },
  '1/4T': { label: '1/4 tercina', beats: 2 / 3 },
  '1/8D': { label: '1/8 pontuada', beats: 0.75 },
  '1/8':  { label: '1/8', beats: 0.5 },
  '1/8T': { label: '1/8 tercina', beats: 1 / 3 },
  '1/16': { label: '1/16', beats: 0.25 },
};

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { DEFAULT_SETTINGS, FACTORY_PRESETS, presetSettings, DELAY_DIVISIONS };
}
