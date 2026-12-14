"""Read Warfarin's scene index, asset manifest and timed directions.

The desktop keeps a read-only view of the remote cast. Model overrides live in
the player, keyed by the actor slot, never by the character or asset hash.
"""
from __future__ import annotations

import json
import math
import re
from pathlib import Path

from .motion import featured_motion
from .warfarin_clips import load_catalog, motion_asset


def scene_index(root: Path) -> dict[str, str]:
    catalog, _ = load_catalog(root / 'work' / 'warfarin-cache')
    return _scene_index(catalog)


def _scene_index(catalog: dict) -> dict[str, str]:
    scenes = catalog.get('cutscenes')
    if not isinstance(scenes, dict):
        raise ValueError('Warfarin cutscene catalog unavailable')
    return {key: name for key, name in scenes.items()
            if re.fullmatch(r'[A-Za-z0-9_-]{1,120}', key)
            and isinstance(name, str) and re.fullmatch(r'[a-f0-9]{16}\.json', name)}


def _document(root: Path, filename: str, expected: str) -> dict:
    path = motion_asset(root, 'data', filename)
    doc = json.loads(path.read_bytes())
    if not isinstance(doc, dict) or doc.get('format') != expected:
        raise ValueError(f'Expected {expected}')
    return doc


def _number(value, default=0.0) -> float:
    return float(value) if type(value) in (float, int) and math.isfinite(value) else default


def _pose(data: dict) -> dict:
    result = {}
    for field, size in (('position', 3), ('quaternion', 4)):
        v = data.get(field)
        if not isinstance(v, list) or len(v) != size or not all(
            type(x) in (float, int) and math.isfinite(x) for x in v
        ):
            raise ValueError(f'Invalid scene {field}')
        result[field] = v
    return result


def _asset(path, folder: str, files: set[str]) -> str | None:
    if not isinstance(path, str) or path not in files:
        return None
    name = path.removeprefix(folder + '/')
    ext = {'models': 'bin', 'clips': 'bin', 'audio': 'm4a', 'data': 'json'}[folder]
    if name != path and re.fullmatch(r'[0-9a-f]{16}\.' + ext, name):
        return name
    return None


def _directions(action: dict, files: set[str]):
    kind = action.get('kind')
    actor = action.get('actor')
    if kind == 'camera' and action.get('valid', True) and action.get('pose'):
        pose = action['pose']
        drift = action.get('drift') or {}
        yield {
            'kind': 'camera', **_pose(pose), 'fov': min(155, max(5, _number(pose.get('fov'), 35))),
            'tween': max(0, _number((action.get('tween') or {}).get('time'))),
            'drift': _pose(drift['pose']) if drift.get('pose') else None,
            'driftTime': max(0, _number(drift.get('time'))),
        }
    elif kind == 'teleport' or (kind == 'teleport_all' and action.get('active', True)):
        for item in [action] if kind == 'teleport' else action.get('actors', []):
            yield {'kind': 'pose', 'actor': item['actor'], **_pose(item)}
    elif kind == 'show_hide':
        for key in ('show', 'hide'):
            for slot in action.get(key, []):
                yield {'kind': 'visible', 'actor': slot, 'visible': key == 'show'}
    elif kind == 'anim':
        montage = action.get('montage') or {}
        state = str(montage.get('state', '')).lower()
        clips = {part: _asset((montage.get(part) or {}).get('file'), 'clips', files)
                 for part in ('start', 'loop', 'end')}
        if any(clips.values()):
            yield {'kind': 'motion', 'actor': actor, **clips, 'state': state,
                   'label': str(montage.get('tag') or '').split('/')[-1],
                   'speed': max(0.01, _number(montage.get('speed'), 1))}
    elif kind == 'emotion':
        yield {'kind': 'emotion', 'actor': actor,
               'tag': str(action.get('tag', '')).split('/')[-1] if action.get('play', True) else '',
               'weight': min(1, max(0, _number(action.get('weight'), 1)))}


def read_cutscene(root: Path, scene_id: str, language: str, names: dict | None = None) -> dict:
    if language not in ('CN', 'EN') or not isinstance(scene_id, str) or not re.fullmatch(
        r'[A-Za-z0-9_-]{1,120}', scene_id
    ):
        raise ValueError('Invalid cutscene request')
    catalog, _ = load_catalog(root / 'work' / 'warfarin-cache')
    name = _scene_index(catalog).get(scene_id)
    if not name:
        raise ValueError('Unknown cutscene ID')
    manifest = _document(root, name, 'warfstudio.scene-assets')
    records = manifest['files']
    files = {entry['file'] for entry in records}
    for category in ('text', 'voice'):
        files.update(item['file'] for item in manifest.get('languages', {}).get(category, {}).get(language, []))
    scenes = [item['file'] for item in records if item['kind'] == 'scene']
    filename = _asset(scenes[0], 'data', files) if len(scenes) == 1 else None
    if not filename:
        raise ValueError('Missing or ambiguous cutscene document')
    scene = _document(root, filename, 'warfstudio.cutscene')
    if scene.get('id') != scene_id:
        raise ValueError('Cutscene ID mismatch')
    text_name = _asset(scene.get('languages', {}).get('text', {}).get(language), 'data', files)
    text = {}
    if text_name:
        try:
            text = _document(root, text_name, 'warfstudio.scene-text')
        except (OSError, ValueError):
            pass  # English is also embedded in the main document.
    actors = []
    slots = set()
    speakers: dict[str, set[int]] = {}
    for item in scene['actors']:
        slot = item['index']
        model = _asset(item['model'], 'models', files)
        if type(slot) is not int or slot < 0 or slot in slots or not model:
            raise ValueError('Invalid cutscene cast or missing model')
        slots.add(slot)
        idle = (item.get('base_idle') or {}).get('clip') or {}
        entry = (catalog.get('models') or {}).get(item['character']) or {}
        for alias in (item['character'], entry.get('name'), (names or {}).get(item['character'])):
            if isinstance(alias, str) and alias.strip():
                speakers.setdefault(alias.strip().casefold(), set()).add(slot)
        face = _manifests(entry, 'face') if (entry.get('model') or {}).get('glb') == model else {}
        actors.append({**face, 'index': slot, 'character': item['character'], 'model': model,
                       'idle': _asset(idle.get('file'), 'clips', files), **_pose(item['spawn'])})
    nodes = []
    for node in scene['nodes']:
        line = node.get('line') or {}
        local = text.get('lines', {}).get(line.get('Qqqo')) or line
        voice = line.get('voice') or {}
        audio = _asset((voice.get('files') or {}).get(language) or voice.get('file'), 'audio', files)
        spoken = _number((voice.get('durations') or {}).get(language), _number(voice.get('duration')))
        actions = []
        for action in node.get('actions', []):
            for cue in _directions(action, files):
                if 'actor' not in cue or cue['actor'] in slots:
                    actions.append({'at': max(0, _number(action.get('at'))), **cue})
        # Dialogue normally waits for input. Use a deterministic preview length for scrubbing.
        duration = max(_number((node.get('ends') or {}).get('duration')),
                       max((_number(g.get('start')) + _number(g.get('duration'))
                            for g in node.get('groups', [])), default=0),
                       max((a['at'] for a in actions), default=0),
                       max(2, spoken + 0.35, _number(line.get('Qhaw'))) if line else 0)
        choices = [(text.get('options', {}).get(o.get('Q5e7')) or o).get('text', '')
                   for o in node.get('options', [])]
        if duration or choices or actions:
            # Never guess between two appearances of the same actor.
            matched = speakers.get(str(local.get('speaker', '')).strip().casefold(), set())
            nodes.append({**({'voiceActor': next(iter(matched))} if len(matched) == 1 else {}),
                          'id': str(node['id']), 'duration': max(duration, 2 if choices else 0.05),
                          'speaker': local.get('speaker', ''), 'text': local.get('text', ''),
                          'options': choices, 'voice': audio, 'actions': actions})
    if not actors or not nodes:
        raise ValueError('Empty cutscene')
    return {'id': scene_id, 'actors': actors, 'nodes': nodes}


def _manifests(record: dict, *keys: str) -> dict:
    return {key: record[key] for key in keys if isinstance(record.get(key), str)
            and re.fullmatch(r'[0-9a-f]{16}\.json', record[key])}


def _face_cue(clip: dict) -> dict:
    raw = clip.get('face')
    if not isinstance(raw, dict):
        return {}
    cue = {key: raw[key] for key in ('anim', 'emotion')
           if isinstance(raw.get(key), str) and 0 < len(raw[key]) <= 160}
    return {'face': cue} if cue else {}


def character_catalog(root: Path, names: dict[str, str], character: str = '') -> dict:
    """List the viewer's original models, or one model's existing clip index."""
    catalog, _ = load_catalog(root / 'work' / 'warfarin-cache')
    models = catalog.get('models') or {}
    result = []
    for key, record in models.items():
        if not re.fullmatch(r'chr_[A-Za-z0-9_]+', key) or (character and key != character):
            continue
        model = record.get('model') or {}
        glb = model.get('glb')
        if not isinstance(glb, str) or not re.fullmatch(r'[0-9a-f]{16}\.bin', glb):
            continue
        result.append({'id': key, 'model': glb, 'name': record.get('name') or key,
                       **_manifests(record, 'camera', 'face', 'deco', 'decoEffects'),
                       'localName': names.get(key, ''), 'bytes': sum((model.get('bytes') or {}).values())})
    if not character:
        if not result:
            raise ValueError('Warfarin character catalog unavailable')
        return {'characters': result}
    if not result:
        raise ValueError('Unknown character')
    return {'clips': _character_clips(root, models[character])}


def _character_clips(root: Path, model: dict) -> list[dict]:
    key = model.get('clips')
    if not key:
        return []
    entries = json.loads(motion_asset(root, 'data', key).read_bytes())
    if not isinstance(entries, list):
        raise ValueError('Invalid clip catalog')
    clips = [{**_face_cue(clip), 'name': str(clip.get('name') or clip['file']), 'file': clip['file'],
              'source': str(clip.get('source') or ''), 'duration': _number(clip.get('duration')),
              'loop': bool(clip.get('loop'))}
             for clip in entries if isinstance(clip, dict)
             and re.fullmatch(r'[0-9a-f]{16}\.bin', str(clip.get('file')))]
    return clips


def character_performances(root: Path, character: str) -> dict:
    """Resolve menu transitions separately so a missing menu never blocks raw clips."""
    catalog, _ = load_catalog(root / 'work' / 'warfarin-cache')
    model = (catalog.get('models') or {}).get(character)
    if not model or not re.fullmatch(r'chr_[A-Za-z0-9_]+', character):
        raise ValueError('Unknown character')
    clips = _character_clips(root, model)
    menu = {}
    if model.get('menu'):
        menu = json.loads(motion_asset(root, 'data', model['menu']).read_bytes())
        if not isinstance(menu, dict) or menu.get('format') != 1:
            raise ValueError('Invalid character menu')
    # Use the same menu compiler as package playback. No combat, audio or
    # decoration manifests are needed for the menu and daily motion rows.
    programs, _ = featured_motion(
        [dict(clip, bytes=0, downloaded=False) for clip in clips], menu, {}, {},
    )
    return {'programs': programs}
