"""The hotkey grammar: keys, F13-F24 alone, and mouse buttons (pure, runs on Linux)."""
import pytest

from mindsetforest_tracker.archive_capture import Trigger, parse_hotkey, parse_trigger


def test_key_triggers_keep_their_old_values():
    t = parse_trigger("Ctrl + Shift + F9")
    assert t == Trigger("ctrl+shift+f9", ("ctrl", "shift"), vk=0x78)
    assert t.reg_mods == 0x2 | 0x4 and t.mouse is None
    assert parse_trigger("control+win+1").spec == "ctrl+win+1"
    assert parse_trigger("alt+f1").vk == 0x70
    assert parse_hotkey("alt+shift+s") == (0x1 | 0x4, ord("S"))
    assert parse_hotkey("win+1") == (0x8, ord("1"))


def test_f13_to_f24_need_no_modifier():
    assert parse_trigger("f13") == Trigger("f13", (), vk=0x7C)
    assert parse_trigger("F24").vk == 0x87
    assert parse_hotkey("f13") == (0, 0x7C)  # RegisterHotKey with no modifier bits


def test_f1_to_f12_still_need_a_modifier():
    for bad in ("f1", "F12", "f5"):
        with pytest.raises(ValueError, match="needs a modifier and a key"):
            parse_trigger(bad)
        with pytest.raises(ValueError, match="needs a modifier and a key"):
            parse_hotkey(bad)


def test_mouse_buttons_need_a_modifier():
    for bare in ("mouse4", "Mouse5", "mousemiddle"):
        with pytest.raises(ValueError, match="needs a modifier"):
            parse_trigger(bare)
    assert parse_trigger("ctrl+mouse4").mouse == "mouse4"
    assert parse_trigger("shift+Mouse5").mouse == "mouse5"
    t = parse_trigger("Ctrl+Mouse5")
    assert t.spec == "ctrl+mouse5" and t.modifiers == ("ctrl",) and t.mouse == "mouse5"
    assert parse_trigger("alt+shift+mousemiddle").spec == "alt+shift+mousemiddle"
    assert parse_trigger("win+mouse4").modifiers == ("win",)


def test_a_mouse_button_is_not_a_key_hotkey():
    with pytest.raises(ValueError, match="is a mouse button, not a key hotkey"):
        parse_hotkey("ctrl+mouse4")


def test_left_and_right_mouse_are_refused_with_the_reason():
    for bad in ("mouseleft", "ctrl+mouseright", "mouseright+shift"):
        with pytest.raises(ValueError, match="would block normal clicking"):
            parse_trigger(bad)


def test_other_mouse_names_are_refused_by_name():
    with pytest.raises(ValueError, match="unknown mouse button 'mouse3'"):
        parse_trigger("mouse3")
    with pytest.raises(ValueError, match="unknown mouse button 'mousewheel'"):
        parse_trigger("ctrl+mousewheel")


def test_duplicates_are_refused():
    with pytest.raises(ValueError, match="'ctrl' appears twice"):
        parse_trigger("ctrl+ctrl+s")
    with pytest.raises(ValueError, match="'control' appears twice"):
        parse_trigger("ctrl+control+s")


def test_exactly_one_key_token():
    for bad in ("ctrl+s+d", "ctrl+mouse4+s", "mouse4+mouse5", "f13+f14"):
        with pytest.raises(ValueError, match="more than one key"):
            parse_trigger(bad)


def test_empty_and_modifier_only_are_refused():
    with pytest.raises(ValueError, match="is empty"):
        parse_trigger("")
    with pytest.raises(ValueError, match="is empty"):
        parse_trigger(" + ")
    for bad in ("ctrl", "ctrl+shift", "alt+win"):
        with pytest.raises(ValueError, match="needs a key or mouse button"):
            parse_trigger(bad)


def test_unknown_keys_and_bare_letters_are_refused():
    with pytest.raises(ValueError, match="unknown key 'enter'"):
        parse_trigger("alt+enter")
    with pytest.raises(ValueError, match="unknown key"):
        parse_trigger("alt+ś")
    with pytest.raises(ValueError, match="needs a modifier and a key"):
        parse_trigger("s")
    with pytest.raises(ValueError, match="unknown key"):
        parse_trigger("f25")


def test_numpad_keys_need_a_modifier_and_have_their_own_codes():
    assert parse_trigger("ctrl+num1").vk == 0x61          # VK_NUMPAD1, not the top-row '1' (0x31)
    assert parse_trigger("alt+shift+numadd").vk == 0x6B
    assert parse_trigger("ctrl+numdot").vk == 0x6E
    assert parse_trigger("ctrl+1").vk == 0x31
    for bare in ("num1", "numadd"):
        with pytest.raises(ValueError, match="needs a modifier"):
            parse_trigger(bare)
    with pytest.raises(ValueError, match="unknown key"):
        parse_trigger("ctrl+num10")
