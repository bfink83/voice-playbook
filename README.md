# Voice Playbook

**Call a football play out loud, and watch it draw itself.**

Coaches and quarterbacks draw plays by hand. Voice Playbook lets you say the play instead: "Trips right, X has a post, Y runs a 10 yard out." The app parses the call and draws every route on a field diagram. It works for a 5-player flag football set (X, Y, Z, S and the quarterback), the format I play for Israel's national flag football team.

![A typed play call drawn as routes on the field](docs/images/play.png)

## Highlights

- **A rule-based language parser, no AI API.** It understands the way plays are actually called: synonyms ("go", "fly", "streak" and "vert" are the same route), formations with a side ("Trips Right"), bulk calls ("all curls"), reversed phrasing ("dig from X") and depths ("10-yard out").
- **Hard cases handled deliberately.** Word-boundary matching keeps "out" from matching inside "route", and removing a formation call from mid-sentence can't accidentally join unrelated words into a new command.
- **Incremental play building.** Each new call updates only the players it mentions, so you can build a play one sentence at a time. "All <route>" deliberately overrides every receiver.
- **Route geometry from the alignment.** Each route is computed relative to the player's starting spot and side of the field, so routes break toward the sideline or the middle correctly in every formation.
- **Voice or typing.** Uses the browser's built-in speech recognition, with a text box as a fallback.

## Tech

Plain JavaScript, HTML, CSS and SVG, with no framework, build step or backend. The parser and route logic are also loadable from Node, so they can be tested without a browser.

## How it works

```
mic or text box  ->  parser.js (play call -> per-player route, direction, depth)
                 ->  main.js (merges into the current play)
                 ->  routes.js (route -> waypoints in yards)
                 ->  field.js (SVG players and route lines)
```

## Run it

```
python3 -m http.server 8000
```

Then open `http://localhost:8000`. The microphone needs a secure context, so use `localhost` rather than opening the file directly. Voice input works best in Chrome or Safari.

## Known limits

A couple of route phrases still resolve to a shorter match ("post corner" draws a corner). Fixing it means reordering the synonym list, which is noted in the code.
