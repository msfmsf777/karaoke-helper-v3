const signingEnabled = process.env.KH_SIGN_RELEASE === '1';

const requiredSigningEnv = {
  endpoint: process.env.KH_AZURE_SIGNING_ENDPOINT,
  codeSigningAccountName: process.env.KH_AZURE_SIGNING_ACCOUNT,
  certificateProfileName: process.env.KH_AZURE_CERTIFICATE_PROFILE,
  publisherName: process.env.KH_AZURE_PUBLISHER_NAME,
};

const winConfig = {
  target: [
    {
      target: 'nsis',
      arch: ['x64'],
    },
  ],
};

if (signingEnabled) {
  winConfig.signtoolOptions = {
    sign: './scripts/azure-selective-sign.mjs',
    publisherName: requiredSigningEnv.publisherName,
    signingHashAlgorithms: ['sha256'],
  };
} else {
  winConfig.signtoolOptions = {
    sign: './scripts/noop-windows-sign.mjs',
    signingHashAlgorithms: ['sha256'],
  };
}

export default {
  appId: 'com.khelper.v3',
  productName: 'KHelperV3',
  icon: 'src/assets/images/logo_outer.png',
  directories: {
    output: 'release/${version}',
  },
  files: ['dist', 'dist-electron', 'package.json'],
  // resources/python-runtime and resources/bin ship as their own archive (scripts/runtime-pack.mjs), which the
  // installer keeps across in-app updates; see build/installer.nsh.
  afterPack: './scripts/runtime-pack.mjs',
  extraResources: [
    {
      from: 'src/assets/icons',
      to: 'icons',
      filter: ['**/*'],
    },
    {
      from: 'resources/separation',
      to: 'separation',
      filter: ['**/*', '!**/__pycache__/**', '!**/*.pyc'],
    },
    {
      from: 'resources/lyrics',
      to: 'lyrics',
      filter: ['**/*', '!**/__pycache__/**', '!**/*.pyc'],
    },
  ],
  publish: [
    {
      provider: 'github',
      owner: 'msfmsf777',
      repo: 'karaoke-helper-v3',
    },
  ],
  win: winConfig,
  // Double-clicking a .ktheme file opens it in KHelper's theme import.
  fileAssociations: [
    { ext: 'ktheme', name: 'KHelper Theme', description: 'KHelper overlay theme', role: 'Viewer' },
  ],
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
    deleteAppDataOnUninstall: false,
    multiLanguageInstaller: true,
    // The installer include presents this selector only for normal installs; updates stay unattended.
    displayLanguageSelector: false,
    packElevateHelper: true,
    artifactName: '${productName}-Setup-${version}.${ext}',
    include: 'build/installer.nsh',
    installerLanguages: ['en_US', 'zh_TW', 'zh_CN', 'ja_JP', 'ko_KR', 'id_ID', 'th_TH'],
  },
};
