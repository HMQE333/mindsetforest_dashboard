# Code from others in the boxes

The computing in the boxes named below was ported from these works, rewritten for this engine and changed. Their licences allow it on the condition
that the notice goes along, so it stands here in full. Everything else in `boxes/` is under the licence of this plugin.
No code of the 3Blue1Brown films (3b1b/videos, CC BY-NC-SA 4.0) is in here: scenes that recall them were written from the mathematics alone.

## Manim Skill

- Repository: https://github.com/awesome-skills/manim-skill
- Commit: `f8479fa475aace157f12a161519e4bb497a35fbf`
- Taken from: `examples/circle_to_wave.py`
- Used in: `circle_to_wave`, class `CircleToWave` in `boxes/turning.py`
- Changed: several circles and their sums (square, saw, triangle), layout, words, motion
- Taken from: `docs/evaluations/animation-craft-20261029/binary_search-v2.py`, function `steps`
- Used in: `halving_search`, function `steps` in `boxes/searching.py`
- Changed: counted from 1, up to a million things, stopped after any number of questions, drawn as a stair of rows, layout, words, motion

```text
MIT License

Copyright (c) awesome-skills

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Math in Motion

- Repository: https://github.com/hakonstoerholt/math-in-motion
- Commit: `0649d9a68e3820e73141ac93d6d746e839f81870`
- Taken from: `fourier_epicycles.py`
- Used in: `circle_drawing`, class `CircleDrawing` in `boxes/turning.py`
- Changed: the outlines, even steps along the line, the still part left out, layout, words, motion
- Taken from: `double_pendulum.py`, functions `deriv` and `rk4`
- Used in: `close_starts`, functions `_bend` and `_step` in `boxes/futures.py`
- Changed: equal rods and weights put into the formula, one step for any law, two more laws, the distance over time, layout, words, motion

```text
MIT License

Copyright (c) 2026 Håkon Størholt

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Neural networks manim animations

- Repository: https://github.com/dario-doninger/neural-networks-manim-animations
- Commit: `14c1be49d956331a90ed30f1fd5e2e47e9f2ae64`
- Taken from: `animations/03_ill_conditioned_canyon.py`: the valley and its loop of steps
- Used in: `gradient_descent`, functions `_ground` (valley) and `GradientDescent._walk` in `boxes/learning.py`
- Changed: the valley runs from left to right, any step size and number of steps, momentum, two more landscapes, seen from above, layout, words, motion

```text
MIT License

Copyright (c) 2026 Dario Doninger

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## manim-physics

- Repository: https://github.com/Matheart/manim-physics
- Commit: `d37580e07ac67d06c8dfbb78804b8a0256d1502b`
- Taken from: `manim_physics/wave.py`: `RadialWave._wave_z`
- Used in: `ripples_meet`, function `height` in `boxes/futures.py`
- Changed: a whole grid at once, rings that have not arrived yet, divided by the number of sources, a flat picture instead of a surface, the screen and the still lines, layout, words, motion

```text
MIT License

Copyright (c) 2021 Matheart and manim-physics contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
