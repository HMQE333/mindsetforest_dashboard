class SplitAndCopy(Box):
    """A double chain opens from one end and each half is completed: one becomes two."""
    manifest = {
        "id": "split_and_copy",
        "title": {"en": "Split and copy", "pl": "Rozdziel i skopiuj"},
        "says": {"en": "A double chain opens, and each half is the pattern for a new other half.",
                 "pl": "Podwójny łańcuch się otwiera, a każda połowa jest wzorem dla nowej drugiej połowy."},
        "always": {"en": "one double chain opens from one end; each old half gets a new partner of its own",
                   "pl": "jeden podwójny łańcuch otwiera się z jednego końca, a każda stara połowa dostaje nową parę"},
        "good_for": ["DNA replication", "making a mould and a cast", "handing down a craft"],
        "shape": ["splitting", "copying", "template", "one becomes two"],
        "params": {
            "title": {"type": "text", "max": 60, "default": "", "label": {"en": "Title", "pl": "Tytuł"}},
            "old_name": {"type": "text", "max": 24, "default": "old half", "label": {"en": "Name of the old half", "pl": "Nazwa starej połowy"}},
            "new_name": {"type": "text", "max": 24, "default": "new half", "label": {"en": "Name of the new half", "pl": "Nazwa nowej połowy"}},
            "pairs": {"type": "int", "min": 5, "max": 16, "step": 1, "default": 11, "label": {"en": "Pairs", "pl": "Pary"}},
            "opened": {"type": "number", "min": 0, "max": 1, "step": 0.05, "default": 0.7, "label": {"en": "How far it is open", "pl": "Jak daleko się otworzył"}},
        },
        "facts": {"finished": {"label": {"en": "share of pairs copied", "pl": "część skopiowanych par"}, "unit": "%"},
                  "double_chains": {"label": {"en": "complete double chains", "pl": "pełne podwójne łańcuchy"}}},
        "main": ["opened", "pairs"], "ghost": [],
        "links": [["old pairs", "joined to", "old halves"], ["new pairs", "joined to", "old halves"]],
        "example": {"old_name": "stara nić", "new_name": "nowa nić", "pairs": 12, "opened": 0.75},
    }

    def share_open(self, p, opened, i):
        """How far pair i has come apart, 0 to 1."""
        front = opened * (p.pairs + 1.5) - 1.5
        return smooth(min(max((front - i) / 3 + 0.5, 0), 1))

    def facts(self, p):
        copied = sum(1 for i in range(p.pairs) if self.share_open(p, p.opened, i) > 0.85)
        return {"finished": round(100 * copied / p.pairs), "double_chains": 2 if copied == p.pairs else 1 if copied == 0 else 0}

    def picture(self, p, opened):
        names, room = body(p).cut("bottom", 0.7, 0.2)
        left, right = names.columns(2, 0.4)
        xs = np.linspace(room.x0 + 0.5, room.x1 - 0.5, p.pairs)
        top, bottom, rungs, fresh, fresh_top, fresh_bottom = [], [], [], [], [], []
        for i in range(p.pairs):
            apart = self.share_open(p, opened, i)
            y = 0.45 + 1.55 * apart
            top.append((xs[i], room.cy + y))
            bottom.append((xs[i], room.cy - y))
            if apart < 0.35:
                rungs.append([(xs[i], room.cy + y), (xs[i], room.cy - y)])
            if apart > 0.85:
                fresh_top.append((xs[i], room.cy + y - 0.9))
                fresh_bottom.append((xs[i], room.cy - y + 0.9))
                fresh.append([(xs[i], room.cy + y), (xs[i], room.cy + y - 0.9)])
                fresh.append([(xs[i], room.cy - y), (xs[i], room.cy - y + 0.9)])
        parts = [title(p.title)]
        if rungs:
            parts.append(name_part("old pairs", segments(rungs, MUTED, 4)))
        if fresh:
            parts.append(name_part("new pairs", segments(fresh, YELLOW, 3)))
        parts.append(name_part("old halves", line(top, BLUE, 6), line(bottom, BLUE, 6), dots(top + bottom, 0.12, BLUE)))
        if len(fresh_top) > 1:
            parts += [line(fresh_top, YELLOW, 5), line(fresh_bottom, YELLOW, 5)]
        if fresh_top:
            parts.append(dots(fresh_top + fresh_bottom, 0.1, YELLOW))
        parts += [label(p.old_name, 0.4, BLUE, at=left.center, width=left.w), label(p.new_name, 0.4, YELLOW, at=right.center, width=right.w)]
        return parts

    def build(self, p):
        return self.picture(p, p.opened)

    def animate(self, scene, p):
        live = Live(lambda share: self.picture(p, share), 0)
        scene.add(live)
        scene.wait(0.3)
        scene.play(live.to(p.opened, 3.6, linear))
