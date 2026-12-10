// Installer build: `npm run dist`. Tagged versions are built and published by .github/workflows/release.yml.
module.exports = {
    appId: 'app.jkb.sitkit',
    productName: 'Sit Kit',
    extraMetadata: { flavor: 'public' },
    directories: { output: 'dist/public' },
    files: ['**/*', '!out/**', '!test/**', '!tools/**', '!dist/**', '!build/**', '!electron-builder.config.js'],
    win: { target: 'nsis', artifactName: 'sit-kit-setup-${version}.${ext}' },
    // Linux: one AppImage file that runs on most distros and updates itself (built on Linux, by GitHub).
    linux: { target: 'AppImage', category: 'Game', icon: 'build/icon.png', artifactName: 'sit-kit-${version}.${ext}' },
    publish: { provider: 'github', owner: '7akob', repo: 'sit-kit' },
};
