import unittest
from unittest.mock import patch
from release_notes import ARABIC, build_notes, release_content, MARKER
from release_maintenance import apply_patch, archive_patch, draft_tag_repair, planned_archives, preserved_notes, retained_preview_notes, preview, reviewed_translation


def item(tag, pre=False, draft=False, assets=None, body=''):
    return {'tag_name': tag, 'prerelease': pre, 'draft': draft, 'body': body,
            'assets': [{'name': a, 'id':i} for i,a in enumerate(assets or [])]}


class ReleaseTests(unittest.TestCase):
    def test_notes_for_current_and_previous(self):
        p = build_notes('0.24.0','preview',repo='owner/repo',run_id='42')
        self.assertIn('nearest upcoming exam', p)
        self.assertIn('standalone test APK', p)
        self.assertIn('actions/runs/42',p)
        self.assertIsNone(ARABIC.search(p))
        self.assertIn('flashcards',p)
        self.assertIn('appearance modes',release_content('0.23.0'))
        self.assertNotIn('com.study.corner.preview',build_notes('0.24.0','official'))
        with self.assertRaises(ValueError):
            release_content('99.99.99')

    def test_draft_tag_is_preserved(self):
        r = item('v0.24.0-preview.75', True, True, ['YallaStudy-Test-0.24.0.apk'])
        r['id'] = 42
        r['name'] = 'Archived · v0.24.0-preview.75'
        with patch('release_maintenance.call_gh', return_value=r) as gh:
            apply_patch('owner/repo', r, {'name': r['name']})
            self.assertEqual(gh.call_args.args[1]['tag_name'], r['tag_name'])
        old = {**r, 'tag_name': 'untagged-123', 'body': '<!-- yallastudy-archived-preview -->'}
        history = {r['tag_name']: {'release_id': r['id'], 'asset_ids': [0]}}
        with patch('release_maintenance.history_rows', return_value=history), patch('release_maintenance.call_gh', return_value={'ref': 'refs/tags/' + r['tag_name']}):
            repaired = draft_tag_repair('owner/repo', old)
            self.assertEqual(repaired['tag_name'], r['tag_name'])
            self.assertTrue(repaired['draft'])

    def test_unreviewed_localized_notes_are_not_overwritten(self):
        old = item('v0.23.0', body='\u0646\u0633\u062e\u0629 changed')
        with self.assertRaises(ValueError):
            reviewed_translation(old)

    def test_archive_scope(self):
        releases = [item('v0.23.0',assets=['app.apk']),
            item('v0.23.0-preview.1',True,assets=['YallaStudy-Test-0.23.0.apk']),
            item('v0.24.0-preview.8',True,assets=['YallaStudy-Test-0.24.0.apk']),
            item('v0.24.0-preview.10',True,assets=['YallaStudy-Test-0.24.0.apk']),
            item('v0.24.0-preview.99',True,True,assets=['YallaStudy-Test-0.24.0.apk']),
            item('v0.24.0-preview.9',True,assets=['signed-production.apk']),
            item('v0.22.0',assets=[]),item('v0.22.0-preview.1',True,assets=['YallaStudy-Test-0.22.0.apk']),
            item('migration-preview',True,assets=['app.apk'])]
        self.assertEqual({x['tag_name'] for x in planned_archives(releases)}, {'v0.23.0-preview.1','v0.24.0-preview.8'})
        self.assertIsNone(preview(releases[5]))
        self.assertFalse(any(x.get('draft') for x in planned_archives(releases)))

    def test_historical_notes_preserved_idempotently(self):
        old = item('v0.23.0',body='Existing notes with important migration instructions')
        updated = preserved_notes(old)
        self.assertIn(old['body'],updated['body'])
        self.assertIn(MARKER,updated['body'])
        self.assertEqual(updated['name'],'YallaStudy v0.23.0')
        self.assertIsNone(preserved_notes({**old,**updated}))
        self.assertIsNone(preserved_notes(item('v0.24.0-preview.2',True)))
        self.assertIn('Preview #2',retained_preview_notes(item('v0.24.0-preview.2',True,assets=['YallaStudy-Test-0.24.0.apk']))['name'])


if __name__ == '__main__':
    unittest.main(verbosity=2)
