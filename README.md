# Parallel Worlds

A small city of 420 people. Stop it at any moment, change one thing, and watch both futures side by side.

**[Play it in your browser](https://taskmaster-1.github.io/parallel-worlds/)** or **[jump straight to a split city](https://taskmaster-1.github.io/parallel-worlds/#2-982-1-210)**.

![Two copies of a model city joined by orange threads, one for each of the 207 people whose life is now different](docs/day.png)

Here, one person was held up for ten minutes on a Tuesday morning. Two weeks later 278 of the 420 lives are different. In one city 16 people caught the flu. In the other, 185 did.

The first visit starts with a one-minute tour, and **How to play** brings it back.

Most delays change nothing at all. **Find who matters most** tries all 420 people and shows you the one who matters.

Click anyone to follow them. Once the city has split you can compare their two lives, and see exactly who the flu passed through to reach them.

![Following one person across a bridge on their way to work](docs/follow.png)

**Save video** turns any split into a 13-second clip.

## Today’s rescue

Every day there is a new city with a bad flu outbreak, the same one for everybody. You can change one thing. How many people can you save? Shutting a bridge usually makes it worse.

## Run it

```sh
npm install
npm run dev
```

You need Node 24. The compiled engine is included, so you don't need Blood unless you change the simulation.

Then open the address it prints and add `#2-982-1-210` to see the two cities above.

## Why the two futures are a fair comparison

Most simulations draw random numbers from one shared stream. Change anything and every later roll shifts, so the worlds differ for no real reason.

Here every roll belongs to someone: this pair of people on this day, or this building at this moment. Nothing else can disturb it. If two people meet in both worlds on the same day, the same thing happens. The futures only drift apart when somebody is really in a different place, misses someone, or isn't there to notice a fire.

## How it works

| Where | What |
|---|---|
| [`engine/`](engine/) | The city, written in [Blood](https://github.com/anomalyco/blood) and compiled to a 26 KB WebAssembly file |
| [`src/history.ts`](src/history.ts) | Snapshots, rewinding and splitting into two worlds |
| [`src/stage.ts`](src/stage.ts), [`src/city.ts`](src/city.ts) | The 3D view, using three.js |
| [`src/butterfly.ts`](src/butterfly.ts) | The search, spread over several workers |

Two weeks in the city take about 50 ms to simulate on an M5 Mac.

It is a toy, not a model of real epidemics, fires or cities.

## Change the simulation

Install [Blood 0.0.22](https://github.com/anomalyco/blood#get-started) and a `wasm-ld` (`brew install lld`), then:

```sh
npm run engine     # check, test and build the engine
npm run smoke      # test the WebAssembly file
npm run build && npm run test:page   # click through the page (first: npx playwright install chromium)
```

Blood is pre-alpha and changes often, so newer versions may not compile this code.

## Licence

[MIT](LICENSE)
