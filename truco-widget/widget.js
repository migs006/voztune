const M = Modifier, P = ColorProvider, middle = Alignment.CenterVertically;
const K = { ground: P("#1D6B45", "#0D3A26"), ink: P("#FFFFFF", "#FFFFFF"), soft: P("#CFE6D8", "#B7CFC1"), accent: P("#FFD25A", "#FFD25A"), onAccent: P("#1A1A1A", "#1A1A1A"), track: P("#3C8661", "#24563C"), band: P("#FDF8EC", "#2A2620"), onBand: P("#1A1A1A", "#FDF8EC"), softOnBand: P("#5A5246", "#CFC6B4"), markOnBand: P("#C6261C", "#FF7A6E"), line: P("#E3D8BE", "#4A443A"), net: P("#C6261C", "#C6261C"), white: P("#FFFFFF", "#FFFFFF") };
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const disc = (icon, says, onClick, fill, ink, m = M, size = 40, enabled = true) => FilledIconButton(m.size(size), { onClick, enabled, colors: IconButtonDefaults.filledIconButtonColors({ containerColor: fill, contentColor: ink }) }, Icon(icon, M.size(20), { bold: true, contentDescription: says }));
const pill = (text, onClick, fill, ink, m = M, high = 40) => Button(m.height(high), { onClick, shape: CircleShape, colors: ButtonDefaults.buttonColors({ containerColor: fill, contentColor: ink }), contentPadding: PaddingValues({ horizontal: 12 }) }, say(text, 15, FontWeight.SemiBold));

const GOAL = 12, BETS = [1, 3, 6, 9, 12], BET_NAME = { 1: "Truco", 3: "Seis", 6: "Nove", 9: "Doze", 12: "Normal" };

widget = {
  initialState: { names: ["Nós", "Eles"], pts: [0, 0], wins: [0, 0], bet: 1, undo: [] },
  leftOut: { small: ["raise"], tall: ["raise"] },
  actions: {
    point(ctx, a) { const s = ctx.state, t = a.t; if (s.pts.some(p => p >= GOAL)) return;
      s.undo = [...s.undo, [s.pts[0], s.pts[1], s.bet]].slice(-20);
      s.pts[t] = Math.min(GOAL, s.pts[t] + s.bet); s.bet = 1;
      if (s.pts[t] >= GOAL) s.wins[t]++; },
    raise(ctx) { const s = ctx.state; s.bet = BETS[(BETS.indexOf(s.bet) + 1) % BETS.length]; },
    undo(ctx) { const s = ctx.state, u = s.undo[s.undo.length - 1]; if (!u) return; s.undo = s.undo.slice(0, -1);
      for (const t of [0, 1]) if (s.pts[t] >= GOAL && u[t] < GOAL) s.wins[t]--;
      s.pts = [u[0], u[1]]; s.bet = u[2]; },
    rename(ctx, a) { const name = String(a.text ?? "").trim(); if (!name || [...name].length > 12) throw new Error("Use um nome de até 12 letras"); ctx.state.names[a.t ?? 0] = name; },
    newGame(ctx) { const s = ctx.state; s.pts = [0, 0]; s.bet = 1; s.undo = []; },
  },
  render(ctx) {
    const W = ctx.width, H = ctx.height, s = ctx.state, E = edge(ctx), f = ctx.size, flat = H < 160 && f === "wide", small = f === "small" || f === "tall", up = f === "tall";
    const over = s.pts.findIndex(p => p >= GOAL), fs = Math.min(ctx.fontScale, 1.3);
    const barH = flat ? 0 : small ? 60 : 72, ladder = (f === "wide" || f === "large") && H >= 180, ladH = ladder ? 36 * fs : 0;
    const halfW = up ? W : flat ? (W - 110) / 2 : W / 2, narrow = halfW < 120, nameH = flat ? 32 : 40, room = (up ? (H - barH - ladH - 4) / 2 : H - barH - ladH) - 16 - nameH;
    const size = [48, 34, 28, 20].find(z => 1.2 * z * fs <= room && 0.6 * 2 * z <= halfW - E - 16) ?? 20;
    const left = room - 1.2 * size * fs, showStatus = left >= 22 * fs, showWins = f !== "small" && left >= 44 * fs, dots = (up || f === "large") && left - 22 * fs >= 36;
    const status = over >= 0 ? "Venceu" : s.pts[0] === 11 && s.pts[1] === 11 ? "Mão de ferro" : s.pts.includes(11) ? "Mão de onze" : s.bet > 1 ? "Vale " + s.bet : "Até 12";
    const half = t => { const mine = t === 0, ink = mine ? K.ink : K.onBand, soft = mine ? K.soft : K.softOnBand, v = s.pts[t], lit = mine ? K.accent : K.markOnBand;
      const st = over === t ? "Venceu" : over >= 0 ? "Perdeu" : t === 0 ? status : s.pts[1] === 11 ? status : "Até 12";
      return Column((mine ? M.weight(1).fillMaxHeight().background(K.ground) : M.weight(1).fillMaxHeight()).clickable(action("point", { t }), { enabled: over < 0 }).semantics({ contentDescription: "Ponto para o time " + (t + 1) + ", " + s.names[t] + ", " + v }).padding({ start: mine || up ? E : 12, end: narrow ? 8 : 12, top: 8, bottom: 8 }),
        Row(M.fillMaxWidth().height(nameH).clip(RoundedCornerShape(8)).clickable(action("rename", { t })).semantics({ contentDescription: "Renomear time " + (t + 1) }), { verticalAlignment: middle, horizontalArrangement: Arrangement.spacedBy(4) },
          say(s.names[t], 15, FontWeight.SemiBold, ink, M.weight(1, false), { maxLines: flat ? 1 : 2, autoSize: TextAutoSize.StepBased({ minFontSize: 11, maxFontSize: 15 }) }), narrow ? null : Icon("edit", M.size(20), { tint: soft })),
        say(v, size, FontWeight.Bold, ink, M, { fontFeatureSettings: "tnum" }),
        showStatus ? say(st, 13, FontWeight.Medium, lit, M.padding({ top: 4 }), { maxLines: 2 }) : null,
        showWins ? say("Vitórias " + s.wins[t], 13, FontWeight.Normal, soft, M.padding({ top: 4 })) : null,
        dots ? Box(M.weight(1).fillMaxWidth().padding({ top: 12 }), { contentAlignment: Alignment.BottomStart }, Dots(M.fillMaxWidth(), { data: Array.from({ length: GOAL }, (_, i) => (i < v ? 1 : 0)), columns: 6, gap: 0.35, shape: "rounded", color: lit, empty: mine ? K.track : K.line })) : Spacer(M.weight(1))); };
    const split = (up ? Column : Row)(M.fillMaxWidth().weight(1), half(0), Box((up ? M.fillMaxWidth().height(4) : M.width(4).fillMaxHeight()).background(K.net)), half(1));
    const cw = small ? 33 : 42, ch = small ? 44 : 56;
    const card = Canvas(M.size(cw, ch).semantics({ contentDescription: "Carta" }), { viewport: [30, 40] }, d => { d.drawRoundRect({ color: K.white, topLeft: Offset(0, 0), size: Size(30, 40), cornerRadius: CornerRadius(4) }); d.drawRoundRect({ color: K.net, topLeft: Offset(1, 1), size: Size(28, 38), cornerRadius: CornerRadius(4), style: Stroke({ width: 2 }) }); d.drawPath({ path: Path("M15 9L23 20L15 31L7 20Z"), color: K.net }); });
    const lad = !ladder ? null : Row(M.fillMaxWidth().padding({ start: E, end: E, top: 8 }), { horizontalArrangement: Arrangement.spacedBy(6), verticalAlignment: middle },
      say("Valendo", 13, FontWeight.Medium, K.softOnBand), ...BETS.map(b => Box(M.weight(1).heightIn({ min: 28 }).background(b === s.bet ? K.net : K.line, RoundedCornerShape(8)), { contentAlignment: Alignment.Center }, say(b, 13, FontWeight.Bold, b === s.bet ? K.white : K.onBand, M, { fontFeatureSettings: "tnum" }))));
    const main = over >= 0 ? (small ? disc("arrowCounterClockwise", "Nova partida", action("newGame"), K.accent, K.onAccent) : pill("Nova partida", action("newGame"), K.accent, K.onAccent, M.weight(1)))
      : small ? null : pill(BET_NAME[s.bet], action("raise"), K.accent, K.onAccent, M.weight(1));
    const bar = Row(M.fillMaxWidth().height(barH).padding({ start: E, end: 12, vertical: 8 }), { verticalAlignment: middle, horizontalArrangement: Arrangement.spacedBy(8) },
      card, main ?? Spacer(M.weight(1)), small && main ? Spacer(M.weight(1)) : null, disc("arrowBendUpLeft", "Desfazer", action("undo"), K.net, K.white, M, 40, s.undo.length > 0));
    const undo = disc("arrowBendUpLeft", "Desfazer", action("undo"), K.net, K.white, M, 40, s.undo.length > 0);
    if (flat) return Surface({ color: K.band, contentColor: K.onBand }, Row(M.fillMaxSize(), Row(M.weight(1).fillMaxHeight(), half(0), Box(M.width(4).fillMaxHeight().background(K.net)), half(1)),
      Column(M.width(110).fillMaxHeight().padding({ horizontal: 8, vertical: 8 }), { verticalArrangement: Arrangement.SpaceBetween, horizontalAlignment: Alignment.End },
        over >= 0 ? pill("Nova", action("newGame"), K.accent, K.onAccent, M.fillMaxWidth()) : pill(BET_NAME[s.bet], action("raise"), K.accent, K.onAccent, M.fillMaxWidth()), undo)));
    return Surface({ color: K.band, contentColor: K.onBand }, Column(M.fillMaxSize(), split, lad, bar));
  },
};
