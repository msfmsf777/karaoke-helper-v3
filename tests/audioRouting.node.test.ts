import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  areOutputDevicesOverlapping,
  resolveEffectiveDeviceId,
  resolveNativeCompletionRole,
  resolveNativeStartDelays,
  resolveOutputGains,
  type OutputDeviceDescriptor,
} from '../src/audio/outputRouting.ts';
import { NativeAudioPlayer } from '../src/audio/NativeAudioPlayer.ts';

type Listener = () => void;

class FakeAudio {
  src = '';
  crossOrigin = '';
  currentTime = 0;
  duration = 240;
  paused = true;
  volume = 1;
  playCount = 0;
  onended: (() => void) | null = null;
  private readonly listeners = new Map<string, Set<Listener>>();

  load() {}

  async play() {
    this.paused = false;
    this.playCount += 1;
  }

  pause() {
    this.paused = true;
  }

  async setSinkId() {}

  addEventListener(name: string, listener: Listener) {
    const listeners = this.listeners.get(name) ?? new Set<Listener>();
    listeners.add(listener);
    this.listeners.set(name, listeners);
  }

  removeEventListener(name: string, listener: Listener) {
    this.listeners.get(name)?.delete(listener);
  }

  emit(name: string) {
    this.listeners.get(name)?.forEach((listener) => listener());
  }
}

describe('output route resolution', () => {
  it('treats system default destinations as overlapping', () => {
    assert.equal(areOutputDevicesOverlapping(null, null), true);
    assert.equal(areOutputDevicesOverlapping('', 'default'), true);
  });

  it('keeps disabled stream output silent after track volume changes', () => {
    const routing = resolveOutputGains({
      streamDeviceId: 'stream-device',
      headphoneDeviceId: 'headphone-device',
      streamOutputGain: 0,
      headphoneOutputGain: 1,
    });

    assert.deepEqual(routing, {
      stream: 0,
      headphone: 1,
      streamSuppressedForOverlap: false,
    });
    assert.equal(routing.stream * 0.65, 0);
    assert.equal(routing.headphone * 0.65, 0.65);
  });

  it('suppresses the stream route when audible destinations overlap', () => {
    assert.deepEqual(resolveOutputGains({
      streamDeviceId: null,
      headphoneDeviceId: null,
      streamOutputGain: 1,
      headphoneOutputGain: 1,
    }), {
      stream: 0,
      headphone: 1,
      streamSuppressedForOverlap: true,
    });
  });

  it('allows dual output when distinct devices are configured', () => {
    assert.deepEqual(resolveOutputGains({
      streamDeviceId: 'stream-device',
      headphoneDeviceId: 'headphone-device',
      streamOutputGain: 1,
      headphoneOutputGain: 1,
    }), {
      stream: 1,
      headphone: 1,
      streamSuppressedForOverlap: false,
    });
  });

  it('delays the calibrated route only when both native outputs are audible', () => {
    assert.deepEqual(resolveNativeStartDelays(80, true), { stream: 0, headphone: 80 });
    assert.deepEqual(resolveNativeStartDelays(-70, true), { stream: 70, headphone: 0 });
    assert.deepEqual(resolveNativeStartDelays(80, false), { stream: 0, headphone: 0 });
  });

  it('waits for the later audible native route before ending playback', () => {
    assert.equal(resolveNativeCompletionRole(80, true), 'headphone');
    assert.equal(resolveNativeCompletionRole(-70, true), 'stream');
    assert.equal(resolveNativeCompletionRole(-70, false), 'headphone');
  });

  describe('outputDevices resolution and overlap detection', () => {
    const localizedDevices: OutputDeviceDescriptor[] = [
      { deviceId: 'default', label: '預設 - 喇叭 (Realtek(R) Audio)', groupId: 'grp-realtek' },
      { deviceId: 'spk-realtek', label: '喇叭 (Realtek(R) Audio)', groupId: 'grp-realtek' },
      { deviceId: 'headphone-usb', label: '耳機 (USB Audio)', groupId: 'grp-usb' },
    ];

    const englishDevices: OutputDeviceDescriptor[] = [
      { deviceId: 'default', label: 'Default - Speakers (Realtek(R) Audio)', groupId: 'grp-realtek' },
      { deviceId: 'spk-realtek', label: 'Speakers (Realtek(R) Audio)', groupId: 'grp-realtek' },
      { deviceId: 'headphone-usb', label: 'Headphones (USB Audio)', groupId: 'grp-usb' },
    ];

    it('1. overlaps and suppresses stream gain for system default (null or "") matching Windows localized default', () => {
      // Localized Windows default (e.g. Traditional Chinese "預設 - ...")
      assert.equal(areOutputDevicesOverlapping(null, 'spk-realtek', localizedDevices), true);
      assert.equal(areOutputDevicesOverlapping('', 'spk-realtek', localizedDevices), true);
      assert.equal(resolveEffectiveDeviceId(null, localizedDevices), 'spk-realtek');
      assert.equal(resolveEffectiveDeviceId('', localizedDevices), 'spk-realtek');

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: null,
        headphoneDeviceId: 'spk-realtek',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: localizedDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: '',
        headphoneDeviceId: 'spk-realtek',
        streamOutputGain: 0.8,
        headphoneOutputGain: 0.9,
        outputDevices: localizedDevices,
      }), {
        stream: 0,
        headphone: 0.9,
        streamSuppressedForOverlap: true,
      });

      // English Windows default ("Default - ...")
      assert.equal(areOutputDevicesOverlapping(null, 'spk-realtek', englishDevices), true);
      assert.equal(areOutputDevicesOverlapping('', 'spk-realtek', englishDevices), true);
      assert.equal(resolveEffectiveDeviceId(null, englishDevices), 'spk-realtek');

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: null,
        headphoneDeviceId: 'spk-realtek',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: englishDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });

    it('2. overlaps and suppresses stream gain for explicit "default" matching concrete default device', () => {
      assert.equal(areOutputDevicesOverlapping('default', 'spk-realtek', englishDevices), true);
      assert.equal(resolveEffectiveDeviceId('default', englishDevices), 'spk-realtek');

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'default',
        headphoneDeviceId: 'spk-realtek',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: englishDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });

    it('3. overlaps and suppresses stream gain in symmetric direction (Stream = concrete default, Headphone = null or "default")', () => {
      assert.equal(areOutputDevicesOverlapping('spk-realtek', null, englishDevices), true);
      assert.equal(areOutputDevicesOverlapping('spk-realtek', '', englishDevices), true);
      assert.equal(areOutputDevicesOverlapping('spk-realtek', 'default', englishDevices), true);

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'spk-realtek',
        headphoneDeviceId: null,
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: englishDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'spk-realtek',
        headphoneDeviceId: 'default',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: englishDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });

    it('4. does not falsely overlap two different endpoints sharing the same hardware groupId', () => {
      const realtekGroupDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default - Speakers (Realtek(R) Audio)', groupId: 'grp-realtek' },
        { deviceId: 'spk-realtek', label: 'Speakers (Realtek(R) Audio)', groupId: 'grp-realtek' },
        { deviceId: 'spdif-realtek', label: 'Realtek Digital Output (Realtek(R) Audio)', groupId: 'grp-realtek' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', realtekGroupDevices), 'spk-realtek');
      assert.equal(resolveEffectiveDeviceId('spdif-realtek', realtekGroupDevices), 'spdif-realtek');

      assert.equal(areOutputDevicesOverlapping('default', 'spdif-realtek', realtekGroupDevices), false);
      assert.equal(areOutputDevicesOverlapping('spdif-realtek', 'default', realtekGroupDevices), false);
      assert.equal(areOutputDevicesOverlapping(null, 'spdif-realtek', realtekGroupDevices), false);
      assert.equal(areOutputDevicesOverlapping('spdif-realtek', null, realtekGroupDevices), false);

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'spdif-realtek',
        headphoneDeviceId: 'default',
        streamOutputGain: 0.8,
        headphoneOutputGain: 1,
        outputDevices: realtekGroupDevices,
      }), {
        stream: 0.8,
        headphone: 1,
        streamSuppressedForOverlap: false,
      });

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: null,
        headphoneDeviceId: 'spdif-realtek',
        streamOutputGain: 0.8,
        headphoneOutputGain: 1,
        outputDevices: realtekGroupDevices,
      }), {
        stream: 0.8,
        headphone: 1,
        streamSuppressedForOverlap: false,
      });
    });

    it('5. resolves substring names disambiguating "Audio" vs "Speakers (Audio)" when default is "Default - Speakers (Audio)"', () => {
      const ambiguousDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default - Speakers (Audio)', groupId: 'grp-audio' },
        { deviceId: 'dev-speakers', label: 'Speakers (Audio)', groupId: 'grp-audio' },
        { deviceId: 'dev-audio-generic', label: 'Audio', groupId: 'grp-audio' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', ambiguousDevices), 'dev-speakers');
      assert.equal(resolveEffectiveDeviceId(null, ambiguousDevices), 'dev-speakers');

      assert.equal(areOutputDevicesOverlapping('dev-speakers', 'default', ambiguousDevices), true);
      assert.equal(areOutputDevicesOverlapping('dev-audio-generic', 'default', ambiguousDevices), false);
      assert.equal(areOutputDevicesOverlapping(null, 'dev-audio-generic', ambiguousDevices), false);

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'dev-audio-generic',
        headphoneDeviceId: 'default',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: ambiguousDevices,
      }), {
        stream: 1,
        headphone: 1,
        streamSuppressedForOverlap: false,
      });

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'dev-speakers',
        headphoneDeviceId: 'default',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: ambiguousDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });

    it('6. matches "communications" to underlying concrete device and overlaps with "default" only when both point to same device', () => {
      // 6a: OS default and communications point to different concrete devices
      const dualRoleDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default - Speakers (Realtek)', groupId: 'grp-spk' },
        { deviceId: 'communications', label: 'Communications - Headset (Jabra)', groupId: 'grp-jabra' },
        { deviceId: 'dev-spk', label: 'Speakers (Realtek)', groupId: 'grp-spk' },
        { deviceId: 'dev-jabra', label: 'Headset (Jabra)', groupId: 'grp-jabra' },
      ];

      assert.equal(resolveEffectiveDeviceId('communications', dualRoleDevices), 'dev-jabra');
      assert.equal(resolveEffectiveDeviceId('default', dualRoleDevices), 'dev-spk');

      assert.equal(areOutputDevicesOverlapping('communications', 'dev-jabra', dualRoleDevices), true);
      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'communications',
        headphoneDeviceId: 'dev-jabra',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: dualRoleDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });

      assert.equal(areOutputDevicesOverlapping('default', 'communications', dualRoleDevices), false);
      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'communications',
        headphoneDeviceId: 'default',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: dualRoleDevices,
      }), {
        stream: 1,
        headphone: 1,
        streamSuppressedForOverlap: false,
      });

      // 6b: OS default and communications point to the same concrete device
      const sameRoleDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default - Headset (Jabra)', groupId: 'grp-jabra' },
        { deviceId: 'communications', label: 'Communications - Headset (Jabra)', groupId: 'grp-jabra' },
        { deviceId: 'dev-spk', label: 'Speakers (Realtek)', groupId: 'grp-spk' },
        { deviceId: 'dev-jabra', label: 'Headset (Jabra)', groupId: 'grp-jabra' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', sameRoleDevices), 'dev-jabra');
      assert.equal(resolveEffectiveDeviceId('communications', sameRoleDevices), 'dev-jabra');
      assert.equal(areOutputDevicesOverlapping('default', 'communications', sameRoleDevices), true);
      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'communications',
        headphoneDeviceId: 'default',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: sameRoleDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });

    it('7. falls back to single-member groupId when labels are generic ("Default") or empty ("")', () => {
      // Generic label "Default" without " - " separator
      const genericLabelDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default', groupId: 'grp-single' },
        { deviceId: 'dev-single', label: 'My Soundbar', groupId: 'grp-single' },
        { deviceId: 'dev-other', label: 'Other Device', groupId: 'grp-other' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', genericLabelDevices), 'dev-single');
      assert.equal(resolveEffectiveDeviceId(null, genericLabelDevices), 'dev-single');
      assert.equal(areOutputDevicesOverlapping(null, 'dev-single', genericLabelDevices), true);
      assert.equal(areOutputDevicesOverlapping('default', 'dev-single', genericLabelDevices), true);
      assert.equal(areOutputDevicesOverlapping('default', 'dev-other', genericLabelDevices), false);

      assert.deepEqual(resolveOutputGains({
        streamDeviceId: null,
        headphoneDeviceId: 'dev-single',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: genericLabelDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });

      // Empty alias label ""
      const emptyAliasLabelDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: '', groupId: 'grp-single' },
        { deviceId: 'dev-single', label: 'My Soundbar', groupId: 'grp-single' },
        { deviceId: 'dev-other', label: 'Other Device', groupId: 'grp-other' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', emptyAliasLabelDevices), 'dev-single');
      assert.equal(areOutputDevicesOverlapping(null, 'dev-single', emptyAliasLabelDevices), true);
      assert.deepEqual(resolveOutputGains({
        streamDeviceId: 'default',
        headphoneDeviceId: 'dev-single',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: emptyAliasLabelDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });

      // Concrete device has empty label and default label is generic
      const emptyConcreteLabelDevices: OutputDeviceDescriptor[] = [
        { deviceId: 'default', label: 'Default', groupId: 'grp-single' },
        { deviceId: 'dev-single', label: '', groupId: 'grp-single' },
        { deviceId: 'dev-other', label: 'Other Device', groupId: 'grp-other' },
      ];

      assert.equal(resolveEffectiveDeviceId('default', emptyConcreteLabelDevices), 'dev-single');
      assert.equal(areOutputDevicesOverlapping(null, 'dev-single', emptyConcreteLabelDevices), true);
      assert.deepEqual(resolveOutputGains({
        streamDeviceId: null,
        headphoneDeviceId: 'dev-single',
        streamOutputGain: 1,
        headphoneOutputGain: 1,
        outputDevices: emptyConcreteLabelDevices,
      }), {
        stream: 0,
        headphone: 1,
        streamSuppressedForOverlap: true,
      });
    });
  });
});

describe('NativeAudioPlayer', () => {
  it('does not finish loading until the native element is ready', async () => {
    const element = new FakeAudio();
    const player = new NativeAudioPlayer('stream', element as unknown as HTMLAudioElement);
    let resolved = false;
    const loading = player.loadUrl('https://example.test/audio').then(() => {
      resolved = true;
    });

    await Promise.resolve();
    assert.equal(resolved, false);

    element.emit('canplay');
    await loading;

    assert.equal(resolved, true);
  });

  it('can prime a muted route without waiting for readiness', async () => {
    const element = new FakeAudio();
    const player = new NativeAudioPlayer('stream', element as unknown as HTMLAudioElement);
    let resolved = false;

    player.loadUrl('https://example.test/audio', false).then(() => {
      resolved = true;
    });
    await Promise.resolve();

    assert.equal(resolved, true);
  });

  it('supports delayed starts and clears a pending start when paused', async () => {
    const element = new FakeAudio();
    const player = new NativeAudioPlayer('headphone', element as unknown as HTMLAudioElement);

    player.play(5);
    assert.equal(element.playCount, 0);
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(element.playCount, 1);

    player.pause();
    player.play(10);
    player.pause();
    await new Promise((resolve) => setTimeout(resolve, 15));
    assert.equal(element.playCount, 1);
  });
});
