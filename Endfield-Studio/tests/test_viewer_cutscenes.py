import json
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
from unittest import TestCase
from unittest.mock import patch

from studio.server.methods import build_registry
from studio.server.rpc import JsonRpcError
from studio.viewer.cutscenes import character_catalog, read_cutscene


class CutsceneTest(TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        self.folder = self.root / 'inputs/warfarin/data'
        self.folder.mkdir(parents=True)
        self.index = {'cutscenes': {'example': 'a' * 16 + '.json'}}
        mock = patch('studio.viewer.cutscenes.load_catalog', return_value=(self.index, 'version'))
        mock.start()
        self.addCleanup(mock.stop)
        self.model = 'models/' + 'd' * 16 + '.bin'
        self.motion = 'clips/' + 'e' * 16 + '.bin'
        self.text = 'data/' + 'f' * 16 + '.json'
        self.pose = {'position': [0, 0, 0], 'quaternion': [0, 0, 0, 1]}
        self.write('a', {'format': 'warfstudio.scene-assets', 'files': [
            {'kind': 'scene', 'file': 'data/' + 'b' * 16 + '.json'},
            {'kind': 'model', 'file': self.model}, {'kind': 'clip', 'file': self.motion}],
            'languages': {'text': {'CN': [{'file': self.text}]}}})
        self.write('f', {'format': 'warfstudio.scene-text', 'lines': {'key': {'text': '你好'}}})
        self.scene = {'format': 'warfstudio.cutscene', 'id': 'example',
                      'languages': {'text': {'CN': self.text}},
                      'actors': [{'index': n, 'character': 'same', 'model': self.model,
                                  'spawn': self.pose} for n in (0, 2)],
                      'nodes': [{'id': 'abc', 'line': {'Qqqo': 'key', 'text': 'Hi'}, 'actions': [
                          {'kind': 'camera', 'valid': False},
                          {'kind': 'camera', 'pose': self.pose, 'at': 3},
                          {'kind': 'teleport_all', 'actors': [{'actor': 2, **self.pose}]},
                          {'kind': 'anim', 'actor': 0, 'montage': {
                              'loop': {'file': self.motion}, 'end': {'file': 'clips/../bad'}}},
                          {'kind': 'show_hide', 'hide': [2, 99]},
                      ]}]}
        self.write('b', self.scene)

    def write(self, key, value):
        (self.folder / (key * 16 + '.json')).write_text(json.dumps(value), encoding='utf8')

    def test_rpc_uses_manifest_and_keeps_duplicate_character_instances(self):
        registry = build_registry()
        ctx = SimpleNamespace(data_root=self.root)
        self.assertEqual(registry['viewer.cutscenes'](ctx, {}), {'ids': ['example']})
        scene = registry['viewer.cutscene'](ctx, {'id': 'example'})
        self.assertEqual([actor['index'] for actor in scene['actors']], [0, 2])
        node = scene['nodes'][0]
        self.assertEqual(node['text'], '你好')
        self.assertGreaterEqual(node['duration'], 3)
        self.assertEqual([a['kind'] for a in node['actions']], ['camera', 'pose', 'motion', 'visible'])
        self.assertIsNone(node['actions'][2]['end'])
        self.assertEqual(node['actions'][2]['loop'], self.motion.split('/')[1])
        self.assertEqual(read_cutscene(self.root, 'example', 'EN')['nodes'][0]['text'], 'Hi')

    def test_face_rig_requires_exact_model_and_voice_requires_unique_speaker(self):
        face = 'c' * 16 + '.json'
        self.index['models'] = {
            'same': {'model': {'glb': self.model.split('/')[1]}, 'face': face},
            'other': {'model': {'glb': 'e' * 16 + '.bin'}, 'face': face},
        }
        self.write('f', {'format': 'warfstudio.scene-text',
                         'lines': {'key': {'speaker': '名字', 'text': '你好'}}})
        duplicate = read_cutscene(self.root, 'example', 'CN', {'same': '名字'})
        self.assertNotIn('voiceActor', duplicate['nodes'][0])
        self.scene['actors'][1]['character'] = 'other'
        self.write('b', self.scene)
        unique = read_cutscene(self.root, 'example', 'CN', {'same': '名字'})
        self.assertEqual(unique['nodes'][0]['voiceActor'], 0)
        self.assertEqual(unique['actors'][0]['face'], face)
        self.assertNotIn('face', unique['actors'][1])

    def test_optional_catalog_data_cannot_redirect_file_requests(self):
        name, manifest = 'chr_01_test', 'c' * 16 + '.json'
        self.index['models'] = {name: {
            'model': {'glb': 'd' * 16 + '.bin'}, 'clips': manifest, 'face': manifest,
            'deco': '../' + manifest, 'decoEffects': [manifest]}}
        self.write('c', [{'file': 'e' * 16 + '.bin', 'face': {'emotion': 'happym', 'anim': 'talk'}},
                         {'file': 'f' * 16 + '.bin', 'face': {'emotion': [], 'anim': 'x' * 200}}])
        record = character_catalog(self.root, {})['characters'][0]
        self.assertEqual(record['face'], manifest)
        self.assertNotIn('deco', record)
        self.assertNotIn('decoEffects', record)
        clips = character_catalog(self.root, {}, name)['clips']
        self.assertEqual(clips[0]['face'], {'emotion': 'happym', 'anim': 'talk'})
        self.assertNotIn('face', clips[1])

    def test_rejects_unknown_scene_and_untrusted_references(self):
        registry = build_registry()
        ctx = SimpleNamespace(data_root=self.root)
        for value in (None, '../x', 'https://example.invalid/test', []):
            with self.assertRaises(JsonRpcError):
                registry['viewer.cutscene'](ctx, {'id': value})
        for prop, value in [('model', 'models/' + '0' * 16 + '.bin'), ('index', 2),
                            ('spawn', dict(self.pose, position=[0, float('nan'), 2]))]:
            with self.subTest(prop=prop):
                actor = self.scene['actors'][0]
                before = actor[prop]
                actor[prop] = value
                self.write('b', self.scene)
                with self.assertRaises(ValueError):
                    read_cutscene(self.root, 'example', 'CN')
                actor[prop] = before

    def test_character_browser_only_resolves_real_model_and_clip_entries(self):
        self.index['models'] = {
            'chr_01_test': {'model': {'glb': 'a' * 16 + '.bin', 'bytes': {'body': 12}},
                            'clips': 'c' * 16 + '.json', 'name': 'Sample', 'camera': 'a' * 16 + '.json'},
            'chr_02_bad': {'model': {'glb': '../bad.bin'}},
            'npc_test': {'model': {'glb': 'e' * 16 + '.bin'}},
        }
        self.write('c', [{'file': 'e' * 16 + '.bin', 'name': 'idle', 'loop': True},
                         {'file': '../../not-a-clip'}])
        data = character_catalog(self.root, {'chr_01_test': '测试'})['characters']
        self.assertEqual(len(data), 1)
        self.assertEqual(data[0]['localName'], '测试')
        self.assertEqual(data[0]['bytes'], 12)
        self.assertEqual(data[0]['camera'], 'a' * 16 + '.json')
        self.index['models']['chr_01_test']['camera'] = '../invalid.json'
        self.assertNotIn('camera', character_catalog(self.root, {})['characters'][0])
        clips = character_catalog(self.root, {}, data[0]['id'])['clips']
        self.assertEqual([clip['name'] for clip in clips], ['idle'])
        with self.assertRaises(ValueError):
            character_catalog(self.root, {}, '../outside')

    def test_performances_use_the_menu_exit_and_never_request_body_assets(self):
        clip, loop = 'e' * 16 + '.bin', 'f' * 16 + '.bin'
        self.index['models'] = {
            'chr_01_test': {'model': {'glb': 'd' * 16 + '.bin'},
                            'clips': 'c' * 16 + '.json', 'menu': 'a' * 16 + '.json'}
        }
        self.write('c', [{'file': clip, 'duration': 2}, {'file': loop, 'duration': 4}])
        self.write('a', {'format': 1, 'states': {
            'Relax.React': {'clip': clip, 'exit': {'to': 'Relax.Idle', 'at': 1.75, 'fade': 0.25}},
            'Relax.Idle': {'clip': loop, 'loop': True},
            'Relax.SP1': {'clip': '../outside.bin'},
        }})
        method = build_registry()['viewer.performances']
        ctx = SimpleNamespace(data_root=self.root)
        args = {'character': 'chr_01_test'}
        programs = method(ctx, args)['programs']
        self.assertEqual(list(programs), ['@react'])
        recipe = programs['@react']
        self.assertTrue(recipe['loopTail'])
        self.assertEqual([p['file'] for p in recipe['parts']], [clip, loop])
        self.assertEqual(recipe['parts'][1]['at'], 1.75)
        self.assertEqual(recipe['parts'][1]['fade'], 0.25)
        for params in ({}, {'character': 'unknown'}, {'character': []}):
            with self.assertRaises(JsonRpcError):
                method(ctx, params)
        self.write('a', {'format': 2})
        with self.assertRaises(JsonRpcError):
            method(ctx, args)
        self.assertEqual(len(character_catalog(self.root, {}, args['character'])['clips']), 2)
