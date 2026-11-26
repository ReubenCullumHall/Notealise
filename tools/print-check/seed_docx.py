#!/usr/bin/env python3
"""Add the Word-document note to a vault seed.py made: python3 seed_docx.py <vault-dir>

"Word" holds what seed.py's notes don't: italic, bold italic, strike, a numbered
list that starts at 3, a second numbered list after a heading (it must count from
1 again), a three-level bullet list, a quote inside a quote, a flow chart, a
formula in a heading, a picture in a list, a long table, a horizontal line, a
heading with a highlight, and characters a Word file can't hold.
"""
import sys

vault = sys.argv[1]
open(vault + '/Physics/Word.md', 'w').write('''# Word

Plain, *italic*, ***bold italic***, ~~struck~~, `code span`, H<sub>2</sub>O and x<sup>2</sup>.
A stray \x01control character and an emoji 🙂 stay put.

3. third
4. fourth
5. fifth

## Next list

1. one
2. two
   1. two-a

- top
  - middle
    - bottom

> Outer quote
>
> > Inner quote

```mermaid
flowchart LR
  A[Start] --> B{Choose}
  B -->|Yes| C[Done]
  B -->|No| A
```

### Energy $E = mc^2$

- ![tiny](tiny.png) a picture in a list

---

| Planet | Moons | Notes |
|:-------|------:|:-----:|
| Mercury | 0 | hot |
| Venus | 0 | hotter |
| Earth | 1 | home |
| Mars | 2 | red |

## <mark class="hl-green">Marked heading</mark>

The end.
''')
