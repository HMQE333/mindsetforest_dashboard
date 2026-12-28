"""How the shelf is laid out for whoever chooses from it: which boxes stand together, by what a learner wants to see. Only the order in the
catalogue and the heads between the groups come from here; what a box shows is in its own manifest."""

GROUPS = [
    ("AMOUNTS AND CURVES", """
        bars parts_of_whole shared_cost population_grid values_mean_median true_size scale_ladder function_plot compare_curves tangent_slope area_under_curve"""),
    ("WHAT COMES AFTER WHAT", """
        timeline time_view process_steps cycle exchange shifted_rows call_stack stack_or_queue flow_path"""),
    ("WHAT KEEPS A LEVEL, WHAT TIPS IT", """
        stock_and_flow feedback_loop valve_by_itself disturbance_response taking_over balance_point tipping_point bottleneck"""),
    ("GROWING, SPREADING, CHANCE", """
        compound_growth generations network_spread selection_pressure diffusion spreading_out samples bell_curve sampling_bell close_starts"""),
    ("PARTS, PLACES, LIKENESS", """
        tree sets_overlap quadrants analogy_bridge memory_palace places_on_map route cut_open scaled_solid"""),
    ("HOW A THING WORKS", """
        wheel_and_catch turning_wheels lever_balance meshing_rows lifted_parts sieve_by_size pushed_divider stream_past floating_body template_copy"""),
    ("MOTION, WAVES, LIGHT, EARTH", """
        thrown_body pendulum oscillator orbit moving_source wave_sum piano_keys ripples_meet color_mixing lens_focus ray_at_border bent_sight light_and_view sun_height
        rising_parcel"""),
    ("COMPUTERS AND LEARNING MACHINES", """
        sorting halving_search same_recipe linked_records layers neural_votes gradient_descent word_attention sliding_filter"""),
    ("MATHEMATICS SEEN", """
        two_ways matrix_transform eigen_directions arrows_agree complex_turn circle_to_wave circle_drawing signal_winding series_fit flow_field"""),
]
GROUP_OF = {box_id: name for name, ids in GROUPS for box_id in ids.split()}
_PLACE = {box_id: k for k, box_id in enumerate(GROUP_OF)}


def in_order(ids) -> list:
    """A box that nobody has put into a group stands at the end; a test sees to it that there is none among ours."""
    return sorted(ids, key=lambda box_id: _PLACE.get(box_id, len(_PLACE)))

# What the planner is told of a parameter where the word on the page is longer than it needs; "" where name and place say it.
HINTS = {
    "bars": {"highlight": "", "against": "bar that measures the others"},
    "parts_of_whole": {"values": "whole by whole", "highlight": "", "as_share": "each = 100%", "sketch": "made up: no numbers"},
    "true_size": {"names": "", "sizes": "", "enlarge": ""}, "scale_ladder": {"values": "above 0"},
    "compare_curves": {"first": "", "second": "", "floor_zero": "cut at 0", "mark_x": "values written here", "reference": "a line: 'formerly 100'"},
    "function_plot": {"expression": "", "show_formula": "off outside maths"}, "tangent_slope": {"expression": ""}, "area_under_curve": {"expression": ""},
    "time_view": {"start": "", "seen_from": ""}, "process_steps": {"changes": "done to the thing", "left": "% left after each (empty = all)", "back_from": "", "moment": ""},
    "cycle": {"highlight": ""}, "exchange": {"moment": "sent so far", "lost": ""}, "shifted_rows": {"moment": "looked at"},
    "call_stack": {"moment": "steps so far"}, "stack_or_queue": {"items": "as they arrive", "taken": "", "results": "what each becomes"},
    "flow_path": {"exchange": "taken up +, given off -", "driven_at": "place that drives it"},
    "stock_and_flow": {"reference": "a line: 'formerly 100'", "inflow": "each time", "start": ""}, "feedback_loop": {"gain": "strength", "delay": "", "from_below": "", "back_name": "last step to the first: 'so it cools'"},
    "valve_by_itself": {"level": "at the end", "start": "", "set": "", "band": "moves over", "opens": "when it rises", "open_name": "", "closed_name": ""},
    "color_mixing": {"first": "%", "second": "%", "third": "%"}, "piano_keys": {"tones": "F#, Bb; octave: C5", "german_names": "H, B, cis, es", "shift": "half steps", "show_steps": "", "together": "", "step_name": ""},
    "shared_cost": {"stay": "how many", "go": "may leave", "left": "% of them", "bill_name": "", "fixed": "due whoever is there", "go_cost": "each causes", "stay_cost": "each causes", "sketch": ""},
    "disturbance_response": {"span": "time shown", "normal": ""}, "taking_over": {"names": "who carries it", "drops": "who", "answer": "time they need", "heavy": "slowness"},
    "tipping_point": {"push": ""}, "bottleneck": {"speeds": "", "arriving": ""}, "compound_growth": {"rate": "%", "periods": ""},
    "network_spread": {"people": "", "links": "each has", "chance": "to pass on", "start": "", "draw": "another try"}, "selection_pressure": {"tough_start": "%", "rounds": "with it", "after": "rounds after"},
    "spreading_out": {"times": "further"}, "samples": {"stills": "a second", "swings": "a second"}, "bell_curve": {"mean": "", "x_label": ""}, "sampling_bell": {"sample_size": ""},
    "close_starts": {"start": "angle", "gap": "degrees (weather: units)"},
    "tree": {"paths": "whole > part > smaller, each up to 16 characters"}, "quadrants": {"corners": "top left, right, bottom left, right", "x": "0 to 10", "y": "0 to 10"},
    "analogy_bridge": {"known": "", "new_parts": "", "links": "what the pair shares", "breaks": "where it stops", "break_at": "that pair"},
    "memory_palace": {"images": "", "facts": ""},
    "places_on_map": {"places": "", "east": "longitude, west < 0", "north": "latitude, south < 0", "when": "", "sea": "which places by ship", "canals": "Suez, Panama", "came_from": "which place (empty = previous)", "earth": "", "borders": "today's", "moment": "reached"},
    "route": {"broken": "link", "closed": "place"}, "cut_open": {"sketch": "no numbers", "ball": "", "layers": "from outside in", "highlight": ""}, "scaled_solid": {"times": "", "cut": "", "small": "edge_name of the small one"},
    "wheel_and_catch": {"steps": "teeth or ticks", "catch": "in place"}, "turning_wheels": {"chain": ""}, "lifted_parts": {"profile": "0 to 10", "needed": "0 to 10", "odd": "tooth cut differently", "off_by": "higher by"},
    "sieve_by_size": {"names": "what comes"}, "stream_past": {"count": ""}, "floating_body": {"density": "water = 1", "liquid": "density", "hollow": "%"},
    "template_copy": {"template": "", "pairs": "what fits what, as A-T", "wrong": "piece"},
    "thrown_body": {"height": "m", "air": "0.3 a football"}, "pendulum": {"angle": "", "damping": ""}, "oscillator": {"damping": "", "frequency": "", "height": "below 0 = down"},
    "orbit": {"eccentricity": ""}, "ripples_meet": {"apart": "waves between them"}, "lens_focus": {"focal": "mm", "screen": "mm from the lens", "adjusts": "dioptres"},
    "ray_at_border": {"angle": "from straight in"}, "bent_sight": {"faster_low": "faster below, %"}, "sun_height": {"day": "172 = 21 June", "tilt": ""},
    "rising_parcel": {"dew": "", "height": "at most, km", "pushed": "on, by wind or a slope"}, "light_and_view": {"place": "degrees"},
    "halving_search": {"count": "", "target": "", "names": "instead of numbers", "asked": ""},
    "same_recipe": {"first_text": "", "second_text": "", "typo": "which letter", "added": "to both", "forgotten": "first text not kept"},
    "linked_records": {"changed": "entry", "new_text": "what it says then", "redone": "marks computed again"}, "layers": {"sizes": "nodes", "strongest": "path"},
    "neural_votes": {"first": "input 1", "second": "input 2", "third": "input 3", "hidden": "", "weights": "into the first neuron, then the next", "out_weights": "", "out_bias": ""},
    "gradient_descent": {"step": "size", "start_x": "", "start_y": ""}, "word_attention": {"tokens": "words", "asks": "which word", "scores": "how well each fits, 0..5", "earlier_only": ""},
    "sliding_filter": {"own": "row by row", "numbers": "own filter", "moment": ""}, "two_ways": {"times": "multiply, not add", "first_step": "", "first_count": "", "second_step": "", "second_count": ""},
    "matrix_transform": {"a": "first arrow to x", "c": "to y", "b": "second arrow to x", "d": "to y"}, "eigen_directions": {"a": "first arrow to x", "c": "to y", "b": "second arrow to x", "d": "to y"},
    "arrows_agree": {"first": "length", "second": "length", "angle": "between them"}, "complex_turn": {"stretch": "", "turn": "degrees"}, "circle_drawing": {"xs": "own", "ys": "own"},
    "signal_winding": {"first": "rhythm, per second", "second": "rhythm", "winding": "turns per second", "x_label": ""}, "series_fit": {"degree": "", "around": ""}, "flow_field": {"u": "own push along x", "v": "along y"},
}

# A shorter first sentence for the planner, where the one on the page is longer than choosing needs.
LINES = {
    "tree": "What is part of what, or comes from what",
    "valve_by_itself": "What it feels moves a pin that shuts or opens the way", "color_mixing": "Lamps add light, paints swallow it", "piano_keys": "Which keys, and how many half steps between them",
    "shared_cost": "Some leave, the bill stays, the share of the rest jumps",
    "parts_of_whole": "Wholes cut into the same named parts", "arrows_agree": "The shadow of one arrow on another, times the length of the other", "circle_drawing": "Arrows on arrows, each turning steadily, draw any outline",
    "memory_palace": "A walk through known places; an image in each holds one thing to remember", "pushed_divider": "What stands between two rooms is pushed to the lower pressure",
    "moving_source": "Waves of a moving source crowd ahead and stretch behind", "diffusion": "Random motion evens out both sides through an opening", "tipping_point": "Almost nothing, until past a threshold it tips",
    "values_mean_median": "The mean is where values balance, the median the middle", "signal_winding": "A signal wound round a circle shows the rhythms hidden in it", "circle_to_wave": "The height of a point that goes round, in time, is a wave",
    "area_under_curve": "A total from strips: the thinner, the closer to the area", "tangent_slope": "Rate of change: the slope of a sliding tangent draws the derivative", "ripples_meet": "Crest on crest is strong, crest on trough still",
    "lens_focus": "Light from one point meets before the screen, on it or behind it", "population_grid": "How many have a trait, and how many of those marked have it", "shifted_rows": "All do the same parts, together or each a little later",
    "function_plot": "How output follows input, and what each parameter does", "sampling_bell": "Averages of random draws, repeated many times", "scaled_solid": "A body made so many times longer",
}


def for_planner(box_id: str, manifest: dict) -> dict:
    """The manifest with its group and its shorter words, as the catalogue hands it out."""
    hints = HINTS.get(box_id, {})
    line = {"line": LINES[box_id]} if box_id in LINES else {}
    return {**manifest, **line, "group": GROUP_OF.get(box_id, "MORE"), "params": {name: {**spec, "hint": hints[name]} if name in hints else spec for name, spec in manifest["params"].items()}}
