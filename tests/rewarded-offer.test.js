import { describe, expect, it } from 'vitest';
import {
  REVIVE_OFFER_ID,
  REVIVE_OFFER_LABEL,
  REWARDED_OFFER_BUTTON_ROLE,
  REWARDED_OFFER_SLOT_ROLE,
  REWARDED_OFFER_UNAVAILABLE_NOTE,
  buildRewardedOfferButton,
  buildRewardedOfferNote,
  buildRewardedOfferSlot,
} from '../src/ui/rewardedOffer.js';
import { LOSS_COUNTDOWN_ROLE, buildLossScreen } from '../src/ui/lossScreen.js';
import { LivesSystem } from '../src/systems/LivesSystem.js';

describe('rewarded offer button', () => {
  it('is a real button with the offer id, the revive label and a touch-sized hit area', () => {
    const html = buildRewardedOfferButton();

    expect(html).toContain('<button type="button"');
    expect(html).toContain(`data-role="${REWARDED_OFFER_BUTTON_ROLE}"`);
    expect(html).toContain(`data-offer="${REVIVE_OFFER_ID}"`);
    expect(html).toContain(REVIVE_OFFER_LABEL);
    expect(REVIVE_OFFER_LABEL).toBe('▶ Watch an ad: +1 life');
    expect(html).toContain('min-height:56px'); // >= 44 px, comfortable for a thumb
    expect(html).toContain('pointer-events:auto'); // the overlay around it ignores the pointer
    expect(html).toContain('tabindex="-1"'); // Space / Enter belong to "retry"
    expect(html).not.toContain('disabled');
  });

  it('is reusable for another offer: its own id and label, escaped', () => {
    const html = buildRewardedOfferButton({ offer: 'double', label: '▶ Double reward <b>' });

    expect(html).toContain('data-offer="double"');
    expect(html).toContain('Double reward &lt;b&gt;');
    expect(html).not.toContain('<b>');
  });

  it('shows a disabled loading state while the ad is requested', () => {
    const html = buildRewardedOfferButton({ busy: true });

    expect(html).toContain('disabled');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain('Loading ad');
    expect(html).not.toContain('Watch an ad');
  });

  it('builds the neutral note and the slot that holds either', () => {
    expect(buildRewardedOfferNote()).toContain('No ad available right now');
    expect(REWARDED_OFFER_UNAVAILABLE_NOTE).toBe('No ad available right now');
    expect(buildRewardedOfferNote('Try later <3')).toContain('Try later &lt;3');

    const slot = buildRewardedOfferSlot('<i>x</i>', { marginTop: 9 });
    expect(slot).toContain(`data-role="${REWARDED_OFFER_SLOT_ROLE}"`);
    expect(slot).toContain('margin-top:9px');
    expect(slot).toContain('<i>x</i>');
  });
});

describe('loss screen with a rewarded offer', () => {
  it('has the button between the tip and the countdown line', () => {
    const { subtitle } = buildLossScreen({
      stats: { survivedSec: 12 },
      tip: 'Keep your distance.',
      remainingSec: 4.5,
      offer: { label: REVIVE_OFFER_LABEL },
    });

    expect(subtitle).toContain(`data-role="${REWARDED_OFFER_SLOT_ROLE}"`);
    expect(subtitle).toContain(`data-offer="${REVIVE_OFFER_ID}"`);
    expect(subtitle).toContain(REVIVE_OFFER_LABEL);
    expect(subtitle.indexOf('Tip:')).toBeLessThan(subtitle.indexOf(REWARDED_OFFER_SLOT_ROLE));
    expect(subtitle.indexOf(REWARDED_OFFER_SLOT_ROLE)).toBeLessThan(subtitle.indexOf(LOSS_COUNTDOWN_ROLE));
    expect(subtitle).toContain('Next try in 5');
  });

  it('is unchanged without an offer', () => {
    const { subtitle } = buildLossScreen({ stats: {}, tip: 'x', remainingSec: 2.5 });

    expect(subtitle).not.toContain('<button');
    expect(subtitle).not.toContain(REWARDED_OFFER_SLOT_ROLE);
    expect(buildLossScreen({ stats: {}, tip: 'x', remainingSec: 2.5, offer: null }).subtitle).toBe(subtitle);
  });
});

describe('LivesSystem.grantLife', () => {
  it('gives one life back and clears a pending respawn', () => {
    const lives = new LivesSystem({ maxLives: 3, respawnDelaySec: 1 });
    lives.loseLife();
    lives.loseLife();
    lives.loseLife();
    expect(lives.lives).toBe(0);

    expect(lives.grantLife(1)).toBe(1);
    expect(lives.lives).toBe(1);
    expect(lives.isRespawnPending()).toBe(false);
  });

  it('never goes above the maximum and ignores nonsense counts', () => {
    const lives = new LivesSystem({ maxLives: 3 });

    expect(lives.grantLife(5)).toBe(3);
    lives.loseLife();
    expect(lives.grantLife(-2)).toBe(2);
    expect(lives.grantLife(Number.NaN)).toBe(2);
    expect(lives.grantLife()).toBe(3);
  });
});
