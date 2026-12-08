// Diary panel: days + notes, and the rival.
// Uses $, el, fmtNum, fmtShort, fmtDuration, errText, kit, settings, G, itemName, highAlch, offers, openItem, marketPrice.

// ---------- diary ----------
let diaryDays = [], diaryDay = null;
async function renderDiary() {
    diaryDays = await kit.diary();
    $('diary').replaceChildren(el('tr', {}, ...['Day', 'Played', 'XP', 'Pics'].map((t, i) => el('th', { textContent: t, className: i ? 'num' : '' }))),
        ...diaryDays.map(d => el('tr', { className: 'click' + (d.day === diaryDay ? ' selected' : ''), onclick: () => showDay(d.day) },
            el('td', { textContent: new Date(d.day + 'T12:00').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' }) + (d.note ? ' ✎' : '') }),
            el('td', { className: 'num', textContent: d.play ? fmtDuration(d.play) : '–' }),
            el('td', { className: 'num', textContent: d.xp ? fmtShort(d.xp) : '–' }),
            el('td', { className: 'num', textContent: d.shots.length || '–' }))));
    showDay(diaryDay || diaryDays[0]?.day);
}
function showDay(day) {
    const d = diaryDays.find(x => x.day === day);
    if (!d) return;
    diaryDay = day;
    [...$('diary').querySelectorAll('tr.click')].forEach((tr, i) => tr.classList.toggle('selected', diaryDays[i].day === day));
    $('diary-day').textContent = new Date(day + 'T12:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
    $('diary-note').value = d.note;
    $('diary-shots').replaceChildren(...d.shots.map(f => el('li', {}, el('a', { textContent: f, onclick: () => kit.openScreenshot(f) }))));
}
let noteTimer;
$('diary-note').oninput = () => {
    clearTimeout(noteTimer);
    noteTimer = setTimeout(async () => {
        const diary = { ...settings.diary, [diaryDay]: $('diary-note').value };
        if (!diary[diaryDay]) delete diary[diaryDay];
        settings = await kit.set('diary', diary);
        const d = diaryDays.find(x => x.day === diaryDay);
        if (d) d.note = $('diary-note').value;
    }, 500);
};
document.querySelectorAll('#diary-tabs button').forEach(b => b.onclick = () => {
    document.querySelectorAll('#diary-tabs button').forEach(x => x.classList.toggle('active', x === b));
    document.querySelectorAll('#diary-panel .sub').forEach(s => s.hidden = s.dataset.sub !== b.dataset.tab);
    if (b.dataset.tab === 'rival' && settings.rival) showRival();
});

// ---------- rival: the player one rank above you ----------
$('rival-skill').append(...['Overall', ...Object.keys(ACTIONS).sort()].map(s => el('option', { value: s, textContent: s })));
async function showRival() {
    const name = settings.myName || settings.hiscoreName;
    $('rival-error').textContent = '';
    if (!name) { $('rival-error').textContent = 'Start the XP tracker or look yourself up in Hiscores first, so the app knows your name.'; return; }
    if (settings.rival) $('rival-skill').value = settings.rival.skill;
    $('rival-out').replaceChildren(el('p', { className: 'hint', textContent: 'Looking up…' }));
    try {
        const skill = $('rival-skill').value, r = await kit.rival(name, skill);
        settings = await kit.getSettings();
        if (!r.rival) { $('rival-out').replaceChildren(el('p', { className: 'answer', textContent: `You are rank 1 in ${skill}. Nobody to chase.` })); return; }
        const gap = r.rival.xp - r.me.xp;
        settings.xpHistory = await kit.recordHistory([name, r.rival.name]); // today's point for both, so the pace can start
        const pace = async (n) => { const p = await kit.xpProgress(n, 7); const g = p.period?.gains.find(x => x.name === skill)?.gained, days = p.period ? (new Date(p.period.to) - new Date(p.period.from)) / 864e5 : 0; return g != null && days > 0 ? g / days : null; };
        const [mine, theirs] = await Promise.all([pace(name), pace(r.rival.name)]);
        const when = mine == null || theirs == null ? 'The app saves both of you once a day; in a few days it can tell when you pass them.'
            : mine <= theirs ? `They gain ${fmtShort(theirs)} XP a day, you ${fmtShort(mine)}: at this pace you do not catch up.`
            : `You gain ${fmtShort(mine - theirs)} XP a day more than them: you pass them in about ${Math.ceil(gap / (mine - theirs))} days.`;
        $('rival-out').replaceChildren(
            el('table', {}, ...[['You', `rank ${fmtNum(r.me.rank)}`, fmtNum(r.me.xp)], [r.rival.name, `rank ${fmtNum(r.rival.rank)}`, fmtNum(r.rival.xp)]]
                .map(c => el('tr', {}, ...c.map((t, i) => el('td', { textContent: t, className: i ? 'num' : '' }))))),
            el('p', { className: 'answer', textContent: `${fmtNum(gap)} XP behind ${r.rival.name} in ${skill}.` }), el('p', { textContent: when }));
    } catch (e) { $('rival-out').replaceChildren(); $('rival-error').textContent = errText(e); }
}
$('rival-load').onclick = showRival;

