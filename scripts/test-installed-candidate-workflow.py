#!/usr/bin/env python3
"""Source gates for real candidate packaging, separate from installed tests."""
import hashlib
import importlib.util
import json
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import unittest
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
CI = (ROOT / '.github/workflows/ci.yml').read_text()
SCOPE = CI.split('\n  scope:\n', 1)[1].split('\n  source:\n', 1)[0]
SOURCE = CI.split('\n  source:\n', 1)[1].split('\n  installed_candidate:\n', 1)[0]
INSTALLED = CI.split('\n  installed_candidate:\n', 1)[1]


class CandidateWorkflow(unittest.TestCase):
    def test_validation_lanes_use_the_approved_scope_and_keep_required_coverage(self):
        for lane in (SOURCE, INSTALLED):
            self.assertIn('    needs: scope\n', lane)
            self.assertIn("if: ${{ needs.scope.outputs.run_full == 'true' }}", lane)
        policy = 'python3 -I -B scripts/check-workflow-supply-chain.py'
        self.assertIn(policy, SCOPE)
        self.assertEqual(CI.count(policy), 1)
        self.assertLess(SOURCE.index('rustup toolchain install 1.100.0'),
                        SOURCE.index('cargo test --locked --manifest-path tools/installer/Cargo.toml'))
        for command in ('cargo fmt --all -- --check',
                        'cargo clippy --locked --target x86_64-unknown-linux-gnu --workspace --all-targets -- -D warnings',
                        'cargo test --locked --target x86_64-unknown-linux-gnu --workspace -- --test-threads=2',
                        'npm --prefix web run build',
                        'npx playwright install --with-deps chromium firefox', 'node tests/browser-acceptance.mjs',
                        'python3 -I -B scripts/test-package-boundary.py'):
            with self.subTest(command=command):
                self.assertIn(command, SOURCE)
        for command in ('python3 -I -B scripts/test-installed-candidate-workflow.py',
                        'python3 -I -B scripts/test-installed-lifecycle-adapter.py'):
            with self.subTest(command=command):
                self.assertIn(command, INSTALLED)
                self.assertEqual(CI.count(command), 1)

    def test_one_real_release_build_feeds_pinned_producer_and_shared_lifecycle(self):
        self.assertEqual(INSTALLED.count('tools/web-build/Cargo.toml -- server --product-root . --config'), 1)
        self.assertIn('--mode release --source-revision "$GITHUB_SHA"', INSTALLED)
        self.assertIn('XSSI_BUILD_METADATA_DIR: ${{ runner.temp }}/install-metadata', INSTALLED)
        self.assertIn('XSSI_FRONTEND_METADATA_FILE: ${{ runner.temp }}/install-metadata/frontend.json', INSTALLED)
        self.assertIn('scripts/package-installed-candidate.sh', INSTALLED)
        self.assertIn('"$CARGO_TARGET_DIR/$SERVER_TARGET/release/handy-desk-server"', INSTALLED)
        self.assertIn('installer="$GITHUB_WORKSPACE/tools/installer"', INSTALLED)
        self.assertNotIn('git -C "$installer" fetch', INSTALLED)
        self.assertIn('python3 -I -B "$installer/tests/installed_lifecycle.py"', INSTALLED)
        self.assertIn('--adapter "$GITHUB_WORKSPACE/scripts/installed-lifecycle-adapter.py" "${candidates[0]}" "$GITHUB_SHA"', INSTALLED)
        self.assertIn('sudo env GITHUB_ACTIONS="$GITHUB_ACTIONS" RUNNER_ENVIRONMENT="$RUNNER_ENVIRONMENT"', INSTALLED)
        self.assertNotIn('package-release.py', INSTALLED)
        self.assertNotIn('git tag', INSTALLED)

    def test_precise_branch_scoped_caches_do_not_replace_real_builds_or_audits(self):
        for lane, cache in ((SOURCE, 'source_cache'), (INSTALLED, 'release_cache')):
            self.assertIn('rust-1.100.0', lane)
            self.assertIn("'Cargo.lock'", lane)
            self.assertIn("'tools/web-build/Cargo.lock'", lane)
            self.assertIn("'web/vite.config.js'", lane)
            self.assertIn("'tools/installer/**'", lane)
            self.assertIn('fingerprint', lane)
            self.assertIn('cargo clean --package handy-desk-server', lane)
            self.assertNotIn('restore-keys:', lane)
            self.assertIn("github.event_name == 'push' && github.ref == 'refs/heads/main'", lane)
            self.assertIn('steps.' + cache + '.outputs.cache-primary-key', lane)
        for version in ('cargo-audit --version 0.22.2', 'cargo-cyclonedx --version 0.5.9', 'node-version: 26.7.0'):
            self.assertIn(version, INSTALLED)
        self.assertIn("cargo audit --version | grep -Fx 'cargo-audit-audit 0.22.2'", INSTALLED)
        self.assertIn("cargo cyclonedx --version | grep -Fx 'cargo-cyclonedx-cyclonedx 0.5.9'", INSTALLED)
        self.assertIn('sha256sum --check SHA256SUMS', INSTALLED)
        self.assertIn('if: ${{ always() }}', INSTALLED)
        self.assertIn('path: ${{ runner.temp }}/install-diagnostics', INSTALLED)

    def test_formal_release_still_requires_current_annotated_tag(self):
        text = (ROOT / 'scripts/package-release.py').read_text()
        self.assertIn('run(["git","cat-file","-t",f"refs/tags/{tag}"])!="tag"', text)
        self.assertIn('official packages require the current annotated version tag at HEAD', text)

    def test_cache_actions_are_exact_allowlisted_references(self):
        spec = importlib.util.spec_from_file_location('workflow_policy', ROOT / 'scripts/check-workflow-supply-chain.py')
        policy = importlib.util.module_from_spec(spec)
        sys.modules[spec.name] = policy
        spec.loader.exec_module(policy)
        policy.validate_workflow('.github/workflows/ci.yml', CI)
        for replacement in ('actions/cache/restore@v4', 'actions/cache/unknown@0400d5f644dc74513175e3cd8d07132dd4860809'):
            with self.subTest(replacement=replacement), self.assertRaises(policy.PolicyError):
                policy.validate_workflow('.github/workflows/ci.yml', CI.replace(
                    'actions/cache/restore@0400d5f644dc74513175e3cd8d07132dd4860809', replacement))

    def test_caller_rejects_wrong_or_dirty_installer_before_execution(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / 'source'
            (source / 'scripts').mkdir(parents=True)
            caller = source / 'scripts/package-installed-candidate.sh'
            shutil.copyfile(ROOT / 'scripts/package-installed-candidate.sh', caller)
            installer = source / 'tools/installer'
            (installer / 'scripts').mkdir(parents=True)
            marker = root / 'producer-was-executed'
            producer = installer / 'scripts/package-installed-candidate.py'
            producer.write_text('from pathlib import Path\nPath(' + repr(str(marker)) + ').touch()\n')
            (installer / 'scripts/verify-foundation.py').write_text('# owned verifier fixture\n')
            subprocess.run(['git', 'init', '--quiet', str(source)], check=True)
            subprocess.run(['git', '-C', str(source), 'add', '.'], check=True)
            subprocess.run(['git', '-C', str(source), '-c', 'user.name=Fixture', '-c',
                            'user.email=fixture@example.invalid', 'commit', '--quiet', '-m', 'Owned source gate fixture'], check=True)
            args = ['bash', str(caller), str(root / 'binary'), str(root / 'metadata'), str(installer), str(root / 'output')]
            foreign = root / 'foreign'
            foreign.mkdir()
            wrong = [*args]
            wrong[-2] = str(foreign)
            self.assertNotEqual(subprocess.run(wrong, capture_output=True).returncode, 0)
            self.assertFalse(marker.exists())
            producer.write_text(producer.read_text() + '# unreviewed modification\n')
            self.assertNotEqual(subprocess.run(args, capture_output=True).returncode, 0)
            self.assertFalse(marker.exists())
            subprocess.run(['git', '-C', str(source), 'checkout', '--', 'tools/installer/scripts/package-installed-candidate.py'], check=True)
            self.assertEqual(subprocess.run(args, capture_output=True).returncode, 0)
            self.assertTrue(marker.exists())

    def test_candidate_write_failure_allows_retry_and_preserves_existing_output(self):
        spec = importlib.util.spec_from_file_location(
            'installed_candidate', ROOT / 'tools/installer/scripts/package-installed-candidate.py')
        candidate = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(candidate)
        revision = '1' * 40
        identity = {'product': 'handy-desk-server', 'version': '4.0.0', 'source_revision': revision,
                    'target': candidate.TARGET}
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            source = root / 'source'
            installer = source / 'tools/installer'
            installer.mkdir(parents=True)
            (source / 'scripts').mkdir()
            shutil.copyfile(ROOT / 'scripts/package-release.py', source / 'scripts/package-release.py')
            for relative in ('config/config.json.example', 'docs/server-release-readme.md', 'LICENSE-APACHE'):
                path = source / relative
                path.parent.mkdir(exist_ok=True)
                shutil.copyfile(ROOT / relative, path)
            (source / 'Cargo.toml').write_text('[workspace.package]\nversion = "4.0.0"\n')
            binary = root / 'handy-desk-server'
            binary.write_bytes(b'candidate server fixture')
            binary.with_suffix('.xssi-web-build.json').write_text(json.dumps({
                'format': 'xssi-web-build-receipt-v1', 'identity': identity,
                'binary_sha256': hashlib.sha256(binary.read_bytes()).hexdigest(),
            }))
            metadata = root / 'metadata'
            (metadata / 'contracts').mkdir(parents=True)
            for name in ('handy-desk-server-schema.json', 'handy-desk-server-state-contract.json', 'handy-desk-server-web-assets.json',
                         'contracts/install.json', 'frontend.json'):
                (metadata / name).write_text('{}')
            (metadata / 'handy-desk-server-identity.json').write_text(json.dumps(identity))

            def build(output):
                return candidate.build_candidate('handy-desk-server', source, binary, metadata, output, installer=installer)

            output = root / 'output'
            with (patch.object(candidate, 'git', side_effect=lambda _, command, *args: '0' if command == 'show' else revision),
                  patch.object(candidate, 'verify_checkout'),
                  patch.object(candidate, 'verify_installer', return_value=revision),
                  patch.object(candidate.subprocess, 'run'),
                  patch.object(candidate.package, 'verify', return_value={'identity': identity})):
                failure = OSError('fixture archive write failed')
                with patch.object(tarfile.TarFile, 'addfile', side_effect=failure), self.assertRaises(OSError) as raised:
                    build(output)
                self.assertIs(raised.exception, failure)
                self.assertFalse(output.exists())

                checksum = output / 'SHA256SUMS'
                chmod = Path.chmod

                def fail_checksum_chmod(path, mode):
                    if path == checksum:
                        raise PermissionError('fixture checksum chmod failed')
                    return chmod(path, mode)

                with (patch.object(Path, 'chmod', new=fail_checksum_chmod),
                      self.assertRaisesRegex(PermissionError, 'fixture checksum chmod failed')):
                    build(output)
                self.assertFalse(output.exists())

                archive = build(output)
                archive_contents = archive.read_bytes()
                expected = f'{hashlib.sha256(archive_contents).hexdigest()}  {archive.name}\n'
                self.assertEqual(checksum.read_text(), expected)
                with self.assertRaisesRegex(ValueError, 'fresh absolute directory'):
                    build(output)
                self.assertEqual(archive.read_bytes(), archive_contents)
                self.assertEqual(checksum.read_text(), expected)

                contested = root / 'contested'
                foreign_checksum = contested / 'SHA256SUMS'
                digest = candidate.binary_digest

                def add_existing_checksum(path):
                    if path.parent == contested:
                        foreign_checksum.write_text('existing checksum')
                    return digest(path)

                with patch.object(candidate, 'binary_digest', side_effect=add_existing_checksum):
                    with self.assertRaises(FileExistsError) as raised:
                        build(contested)
                self.assertEqual(raised.exception.filename, str(foreign_checksum))
                self.assertEqual(list(contested.iterdir()), [foreign_checksum])
                self.assertEqual(foreign_checksum.read_text(), 'existing checksum')


if __name__ == '__main__':
    unittest.main()
