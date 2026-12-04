import { describe, expect, it, vi } from 'vitest';
import {
  PauseMenu,
  GRAPHICS_CHOICES,
  normalizePauseSettings,
  formatPauseSettingValue,
  graphicsChoiceLabel,
} from '../src/ui/PauseMenu.js';
import { sensitivityToSlider } from '../src/core/Settings.js';

const BASE = {
  soundOn: true, musicOn: true, volume: 1, sensitivity: 1, mouseCapture: true, showMouseCapture: true,
  soundMutedByPortal: false, graphics: { available: false, preference: 'auto', activeTier: null },
  shape: 'spherical', arenaRadius: 24, arenaHeight: 25, roundCount: 10, initialTeamSize: 3,
};

/** A menu without DOM: only the fields the logic under test touches. */
function createMenu(state = {}) {
  const menu = Object.create(PauseMenu.prototype);
  const element = () => ({ style: { display: '' }, textContent: '', attrs: {}, setAttribute(k, v) { this.attrs[k] = v; }, dataset: {} });
  menu._paused = true;
  menu._view = 'main';
  menu._settings = normalizePauseSettings(state, BASE);
  menu._suspendSettingsEvents = false;
  menu._lastVolumePreviewAt = 0;
  menu._onSettingsChange = vi.fn();
  menu._soundCallbacks = {};
  menu._settingsRows = { graphics: element(), mouseCapture: element(), sensitivity: element(), arenaRadius: element() };
  menu._toggles = { soundOn: element(), musicOn: element(), mouseCapture: element() };
  menu._soundLabel = element();
  menu._graphicsButtons = GRAPHICS_CHOICES.map((choice) => ({ ...element(), dataset: { graphics: choice } }));
  menu._settingsInputs = { volume: element(), sensitivity: element() };
  menu._settingsOutputs = { volume: element(), sensitivity: element() };
  menu._mainView = element();
  menu._confirmView = element();
  menu._restartButton = { focus: vi.fn() };
  menu._confirmNoButton = { focus: vi.fn() };
  return menu;
}

describe('pause menu state', () => {
  it('normalises and clamps every field, keeping what is missing from the previous state', () => {
    const state = normalizePauseSettings({ volume: 4, sensitivity: 0, soundOn: false, musicOn: 'yes', roundCount: 99 }, BASE);
    expect(state).toMatchObject({ volume: 1, sensitivity: 0.4, soundOn: false, musicOn: true, roundCount: 20, mouseCapture: true });
    expect(normalizePauseSettings({}, BASE)).toEqual(BASE);
  });

  it('only knows the four graphics choices and "auto" as the fallback', () => {
    expect(normalizePauseSettings({ graphics: { available: true, preference: 'ultra' } }, BASE).graphics).toEqual({ available: true, preference: 'auto', activeTier: null });
    expect(normalizePauseSettings({ graphics: { available: true, preference: 'low', activeTier: 'auto' } }, BASE).graphics.activeTier).toBe(null);
    expect(GRAPHICS_CHOICES).toEqual(['auto', 'high', 'medium', 'low']);
  });

  it('formats the values the rows show', () => {
    expect(formatPauseSettingValue('volume', 0.456)).toBe('46%');
    expect(formatPauseSettingValue('sensitivity', 1)).toBe('1.00x');
    expect(formatPauseSettingValue('sensitivity', 2.5)).toBe('2.50x');
    expect(formatPauseSettingValue('arenaRadius', 24)).toBe('24.0 m');
    expect(formatPauseSettingValue('roundCount', 7.2)).toBe('7');
  });

  it('shows the tier next to Auto only while Auto is the choice', () => {
    expect(graphicsChoiceLabel('auto', { preference: 'auto', activeTier: 'medium' })).toBe('Auto (Medium)');
    expect(graphicsChoiceLabel('auto', { preference: 'auto', activeTier: null })).toBe('Auto');
    expect(graphicsChoiceLabel('auto', { preference: 'high', activeTier: 'high' })).toBe('Auto');
    expect(graphicsChoiceLabel('high', { preference: 'auto', activeTier: 'medium' })).toBe('High');
    expect(graphicsChoiceLabel('low', {})).toBe('Low');
  });
});

describe('pause menu rows', () => {
  it('Sound, Music and Mouse Capture toggle and report the whole state', () => {
    const menu = createMenu();
    for (const key of ['soundOn', 'musicOn', 'mouseCapture']) {
      menu.toggleSetting(key);
      expect(menu._settings[key]).toBe(false);
      expect(menu._toggles[key].textContent).toBe('OFF');
      expect(menu._toggles[key].attrs['aria-checked']).toBe('false');
      expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ [key]: false }));
      menu.toggleSetting(key);
      expect(menu._toggles[key].textContent).toBe('ON');
    }
    menu.toggleSetting('volume'); // not a toggle
    menu.toggleSetting('nonsense');
    expect(menu._settings.volume).toBe(1);
  });

  it('shows what the player hears: a portal mute reads OFF whatever the setting says', () => {
    const menu = createMenu({ soundOn: true, soundMutedByPortal: true });
    menu._syncToggleUi();
    expect(menu._toggles.soundOn.textContent).toBe('OFF');
    expect(menu._soundLabel.textContent).toMatch(/muted by site/i);

    menu.refreshSettings({ soundMutedByPortal: false });
    expect(menu._toggles.soundOn.textContent).toBe('ON');
    expect(menu._soundLabel.textContent).toBe('Sound');
  });

  it('refreshSettings follows outside changes without reporting them back', () => {
    const menu = createMenu();
    menu.refreshSettings({ soundOn: false, volume: 0.25 });
    expect(menu._toggles.soundOn.textContent).toBe('OFF');
    expect(menu._settingsOutputs.volume.textContent).toBe('25%');
    expect(menu._settingsInputs.volume.value).toBe('25');
    expect(menu._onSettingsChange).not.toHaveBeenCalled();
  });

  it('the Graphics row exists only with the quality API, and picking a choice reports it', () => {
    const hidden = createMenu();
    hidden._syncGraphicsUi();
    expect(hidden._settingsRows.graphics.style.display).toBe('none');
    hidden.setGraphicsPreference('low'); // no API: nothing happens
    expect(hidden._onSettingsChange).not.toHaveBeenCalled();

    const menu = createMenu({ graphics: { available: true, preference: 'auto', activeTier: 'medium' } });
    menu._syncGraphicsUi();
    expect(menu._settingsRows.graphics.style.display).toBe('');
    expect(menu._graphicsButtons.map((b) => b.textContent)).toEqual(['Auto (Medium)', 'High', 'Medium', 'Low']);
    expect(menu._graphicsButtons.map((b) => b.attrs['aria-checked'])).toEqual(['true', 'false', 'false', 'false']);
    expect(menu._graphicsButtons.map((b) => b.attrs.tabindex)).toEqual(['0', '-1', '-1', '-1']);

    menu.setGraphicsPreference('low');
    expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ graphics: { available: true, preference: 'low', activeTier: 'medium' } }));
    expect(menu._graphicsButtons.map((b) => b.attrs['aria-checked'])).toEqual(['false', 'false', 'false', 'true']);
    expect(menu._graphicsButtons[0].textContent).toBe('Auto'); // no tier next to Auto any more

    menu._onSettingsChange.mockClear();
    menu.setGraphicsPreference('low'); // already chosen
    menu.setGraphicsPreference('ultra'); // not a choice
    expect(menu._onSettingsChange).not.toHaveBeenCalled();
  });

  it('the mouse rows are hidden in touch mode', () => {
    const menu = createMenu();
    menu.setMouseCaptureVisible(false);
    expect(menu._settingsRows.mouseCapture.style.display).toBe('none');
    expect(menu._settingsRows.sensitivity.style.display).toBe('none');
    expect(menu._settings.showMouseCapture).toBe(false);
  });

  it('the volume slider (0..100) reports 0..1 live, and plays a preview', () => {
    const menu = createMenu();
    menu._soundCallbacks.onVolumePreview = vi.fn();
    menu._handleSettingInput({ currentTarget: { value: '35' } }, 'volume', false);
    expect(menu._settings.volume).toBeCloseTo(0.35, 10);
    expect(menu._settingsOutputs.volume.textContent).toBe('35%');
    expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ volume: 0.35 }));
    expect(menu._soundCallbacks.onVolumePreview).toHaveBeenCalledWith(0.35, false);
  });

  it('the sensitivity slider is logarithmic: its middle is exactly 1.00x, its ends 0.4x and 2.5x', () => {
    const menu = createMenu();
    menu._handleSettingInput({ currentTarget: { value: '20' } }, 'sensitivity', false);
    expect(menu._settings.sensitivity).toBeCloseTo(1, 10);
    expect(menu._settingsOutputs.sensitivity.textContent).toBe('1.00x');
    menu._handleSettingInput({ currentTarget: { value: '0' } }, 'sensitivity', false);
    expect(menu._settings.sensitivity).toBeCloseTo(0.4, 10);
    menu._handleSettingInput({ currentTarget: { value: '40' } }, 'sensitivity', false);
    expect(menu._settings.sensitivity).toBeCloseTo(2.5, 10);
    expect(menu._onSettingsChange).toHaveBeenLastCalledWith(expect.objectContaining({ sensitivity: expect.closeTo(2.5, 10) }));

    // the slider position for a stored value
    menu._settings = normalizePauseSettings({ sensitivity: 1 }, BASE);
    expect(menu._sliderValueFor('sensitivity')).toBe(20);
    expect(sensitivityToSlider(0.4)).toBe(0);
  });

  it('developer sliders wait for the release before they report (they rebuild the arena)', () => {
    const menu = createMenu();
    menu._settingsOutputs.arenaHeight = { textContent: '' };
    menu._handleSettingInput({ currentTarget: { value: '40' } }, 'arenaHeight', false);
    expect(menu._onSettingsChange).not.toHaveBeenCalled();
    menu._handleSettingInput({ currentTarget: { value: '40' } }, 'arenaHeight', true);
    expect(menu._onSettingsChange).toHaveBeenCalledTimes(1);
  });
});

describe('restart confirmation', () => {
  it('shows the question on request and goes back on cancel', () => {
    const menu = createMenu();
    menu._setView('confirm');
    expect(menu.isConfirming).toBe(true);
    expect(menu._mainView.style.display).toBe('none');
    expect(menu._confirmView.style.display).toBe('block');

    expect(menu.dismissConfirm()).toBe(true); // Esc / P answer Cancel
    expect(menu.isConfirming).toBe(false);
    expect(menu._mainView.style.display).toBe('block');
    expect(menu._confirmView.style.display).toBe('none');
  });

  it('Esc / P are not used up when no question is open (they resume as usual)', () => {
    const menu = createMenu();
    expect(menu.dismissConfirm()).toBe(false);
    const closed = createMenu();
    closed._setView('confirm');
    closed._paused = false;
    expect(closed.dismissConfirm()).toBe(false);
  });

  it('puts the focus on Cancel, the safe answer, and back on Restart afterwards', () => {
    const menu = createMenu();
    menu._setView('confirm');
    expect(menu._confirmNoButton.focus).toHaveBeenCalled();
    menu._setView('main');
    expect(menu._restartButton.focus).toHaveBeenCalled();
  });
});
