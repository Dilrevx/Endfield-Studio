import os
import sys
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

from studio import paths, platform_compat


class MacLayoutTests(unittest.TestCase):
    def test_frozen_sidecar_finds_app_resources(self):
        with TemporaryDirectory() as tmp, patch.object(sys, 'platform', 'darwin'), \
                patch.object(sys, 'frozen', True, create=True):
            contents = Path(tmp).resolve() / 'Studio.app' / 'Contents'
            binary = contents / 'MacOS' / 'studio_backend'
            resources = contents / 'Resources'
            with patch.object(sys, 'executable', str(binary)):
                self.assertEqual(paths.resource_root(), binary.parent)
                (resources / 'config').mkdir(parents=True)
                (resources / 'config' / 'characters.json').write_text('{}')
                self.assertEqual(paths.resource_root(), resources)

    def test_user_directory_respects_explicit_override(self):
        with TemporaryDirectory() as tmp, patch.dict(os.environ, {}, clear=True), \
                patch.object(platform_compat, 'IS_MACOS', True), \
                patch.object(platform_compat, 'NATIVE_WINDOWS', False), \
                patch.object(Path, 'home', return_value=Path(tmp).resolve()):
            home = Path(tmp).resolve()
            expected = home / 'Library' / 'Application Support' / 'Endfield-Studio' / 'data'
            self.assertEqual(paths.default_data_root(), expected)
            os.environ['XDG_DATA_HOME'] = str(home / 'override')
            self.assertEqual(paths.default_data_root(), home / 'override' / 'Endfield-Studio' / 'data')
