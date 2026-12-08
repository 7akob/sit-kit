# Sit Kit

A desktop window for [2004scape](https://2004.lostcity.rs): the **official, unchanged game** on the left and tools in a sidebar on the right.

Sit Kit never touches the game itself. It does not read or change the client and draws nothing over it.
Everything works from outside: the official hiscores and markets websites, your own mouse/keyboard activity (for the AFK
countdown), and screenshots of the window.

## Install
Download `sit-kit-setup-<version>.exe` from [Releases](https://github.com/7akob/sit-kit/releases) and run it.
Windows may warn about an unknown publisher (the app is not code-signed): *More info → Run anyway*.
The app updates itself.

## What's in it
Worlds with ping, AFK countdown, timers, notes, hiscores with a skill calculator, an XP tracker, market prices,
item/monster/clue/spell lookup, money making, a goal planner, a diary, quests, screenshots and links.
A feature shows in a release only after it has been tested in game.

## Build from source
Needs [Node.js](https://nodejs.org). `npm install`, then `npm start` to run it, `npm test` for the tests,
`npm run dist` for the installer.

Game data (items, monsters, skills) is extracted from [LostCityRS/Content](https://github.com/LostCityRS/Content) (MIT)
with `node tools/extract-gamedata.js <Content checkout>`.

Not affiliated with Jagex or the Lost City team.

MIT licensed.
