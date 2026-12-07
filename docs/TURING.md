# al:turing – names and design

The app is called **al:turing**, a bow to Alan Turing (1912–1954), logician, mathematician, cryptanalyst and one of the
founders of computer science. The bow shows in the name and in the design; the areas of the app keep plain names
(calendar, search …).

## 1. Name

| What | Value | Why |
|---|---|---|
| Display name | **al:turing** | Window title, About dialog, documentation |
| Technical name | `alturing` | Windows allows no colon in file and folder names |
| App identifier (bundle ID) | `de.alturing.desktop` | Determines the data folder |

## 2. Terms

The terms below are **not shown in the interface** (D-101); they briefly appeared in small capitals above the area
names and were removed again. The list stays as a reference for names in code, documentation and design. The password
manager is called just “password manager” in the interface (D-113); ENIGMA remains its name in code and documentation.

| Area | Term | Meaning | Link to Turing |
|---|---|---|---|
| Workspace | **UNIVERSAL MACHINE** | My workspace | The universal machine (1936): a machine that can imitate any other – like a workspace that takes in everything |
| Start page | **INITIAL STATE** | Start page | Every Turing machine begins in its initial state |
| Pages | **TAPE** / **TAPES** | Page / pages | The tape of the Turing machine, written cell by cell |
| Collections | **TABLES** | Collections | Turing's tables that define the behaviour of a machine |
| Canvas | **MORPHOGEN** | Canvas | His work on morphogenesis (1952): patterns that form on a surface |
| Sections | **HUTS** | Sections | The huts of Bletchley Park; Turing led Hut 8 |
| Favourites | **ACE** | Favourites | His Automatic Computing Engine – and “the ace” |
| Recent | **DELAY LINE** | Recently used | The delay-line memory of the ACE kept what was just in use |
| Search | **BOMBE** | Search | The machine with which Turing and colleagues searched for Enigma settings |
| Quick switcher | **CRIB** | Quick open | A guessed plain text that started a search of the Bombe |
| Calendar | **ORDINAL** | Calendar | His doctoral thesis “Systems of Logic Based on Ordinals” (1938) |
| – month | **ORDINAL** | Month | |
| – week/day | **AGENDA** | Day and week overview | |
| – list | **TIMELINE** | Timeline | |
| – recurrence | **CYCLE** | Recurring events | |
| – time blocks | **INTERVAL** | Time blocks and gaps | |
| – past | **CHRONICLE** | Past events and calendar history | |
| Paragraph markers | **SYMBOLS** | Markers | The symbols a Turing machine writes on its tape |
| Marker overview | **SYMBOL TABLE** | Markers and tasks | |
| Version history | **REWIND** | Versions | Rewinding the tape |
| Trash | **ERASE** | Trash | A Turing machine can erase a symbol – here it stays restorable |
| Settings | **CONFIGURATION** | Settings | Turing's “configuration”: the state of a machine |
| Export | **PUNCH** | Export | Output on paper tape at the Manchester computers Turing worked on |
| Import | **READ** | Import | Reading from paper tape |
| Password manager | **ENIGMA** | Passwords | The machine whose cipher Turing broke; here it protects |

**Note on ENIGMA:** “Enigma” is a registered trademark in Germany for security and authentication software (D-86).
Since D-113 the name no longer appears in the interface, only internally in code and documentation.

## 3. Early design idea (superseded by [DESIGN.md](DESIGN.md))

Guiding idea: **the universal machine** – a tape of cells, a head that reads and writes, states, symbols. Own shapes and
colours only; no photos, logos or third-party graphics.

- **Tape and cells:** pages and lists show subtle cell grids at the edge; the active block carries a read/write head
  marker instead of a handle.
- **Paper tape:** progress (import, export, saving) as a row of punched holes.
- **Bombe drums:** sections and markers get coloured rings in the style of the Bombe's drums.
- **Morphogenesis:** backgrounds of the canvas and of empty views show restrained Turing patterns (reaction–diffusion),
  generated in the program.
- **Type:** a typewriter face for terms, labels and numbers (a free font under the OFL); a readable text face for
  content.
- **Colours:** light “Bletchley” (paper, ink, khaki); dark “Manchester” (dark glass, a phosphor green like the
  cathode-ray tube memory of the Manchester computers). Contrast according to WCAG AA.
