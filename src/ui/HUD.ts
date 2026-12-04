import { GAME_CONFIG, GameState, GameStats } from '../types';
import type { Airship3D } from '../entities/Airship3D';
import type { JoystickState } from '../input';

function getEl<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) {
    throw new Error(`Missing required DOM element: #${id}`);
  }
  return el as T;
}

/**
 * Manages the HTML/CSS tactical HUD overlay, cursor-attached weapon status reticle,
 * mobile virtual joystick, bottom-right 105mm button cooldown ring, and start/result modals.
 */
export class HUD {
  private readonly hud = getEl('hud');
  private readonly hpBar = getEl('hud-hp-bar');
  private readonly hpText = getEl('hud-hp-text');
  private readonly repairBar = getEl('hud-repair-bar');
  private readonly repairText = getEl('hud-repair-text');
  private readonly timeText = getEl('hud-time-text');
  private readonly kills = getEl('hud-kills');
  private readonly sprinterKills = getEl('hud-sprinter-kills');
  private readonly ffAlert = getEl('ff-alert');

  private readonly reticleHud = getEl('reticle-hud');
  private readonly reticleHeatArc = document.getElementById('reticle-heat-arc') as SVGPathElement | null;
  private readonly reticleCdArc = document.getElementById('reticle-cd-arc') as SVGPathElement | null;
  private readonly reticleHeatText = getEl('reticle-heat-text');
  private readonly reticleCdText = getEl('reticle-cd-text');
  private readonly reticleDangerText = getEl('reticle-danger-text');

  private readonly touchJoystick = getEl('touch-joystick');
  private readonly touchJoystickKnob = getEl('touch-joystick-knob');
  private readonly touchHowitzerBtn = getEl<HTMLButtonElement>('btn-howitzer-touch');
  private readonly touchHowitzerRing = document.getElementById('touch-howitzer-ring') as SVGCircleElement | null;
  private readonly touchHowitzerLabel = getEl('touch-howitzer-label');

  private readonly menuOverlay = getEl('menu-overlay');
  private readonly resultOverlay = getEl('result-overlay');
  private readonly resultBadge = getEl('result-badge');
  private readonly resultTitle = getEl('result-title');
  private readonly resultDesc = getEl('result-desc');
  private readonly resRepair = getEl('res-repair');
  private readonly resHp = getEl('res-hp');
  private readonly resKills = getEl('res-kills');
  private readonly resSprinters = getEl('res-sprinters');
  private readonly resTime = getEl('res-time');
  private readonly resFf = getEl('res-ff');

  private ffAlertTimer = 0;

  public syncState(state: GameState): void {
    const isPlaying = state === 'playing';
    document.body.classList.toggle('is-playing', isPlaying);

    this.hud.classList.toggle('hidden', !isPlaying);
    this.hud.setAttribute('aria-hidden', String(!isPlaying));
    this.reticleHud.classList.toggle('hidden', !isPlaying);
    this.touchJoystick.classList.add('hidden');
    this.ffAlert.classList.add('hidden');

    this.menuOverlay.classList.toggle('hidden', state !== 'menu');
    this.resultOverlay.classList.toggle(
      'hidden',
      state !== 'victory' && state !== 'defeat',
    );
  }

  public triggerFriendlyFireAlert(damage: number): void {
    this.ffAlert.textContent = `⚠ 警告：105mm 炮弹误伤友方车队（-${damage} 耐久）！立即避开中央车队！`;
    this.ffAlert.classList.remove('hidden');
    this.ffAlertTimer = 2.4;
  }

  public update(
    dt: number,
    convoyHp: number,
    convoyMaxHp: number,
    repairElapsed: number,
    stats: GameStats,
    airship: Airship3D,
    mouseX: number,
    mouseY: number,
    inDangerZone: boolean,
    isTouchAiming: boolean,
    joystick: JoystickState,
  ): void {
    if (this.ffAlertTimer > 0) {
      this.ffAlertTimer = Math.max(0, this.ffAlertTimer - dt);
      if (this.ffAlertTimer === 0) {
        this.ffAlert.classList.add('hidden');
      }
    }

    const hpPct = Math.max(0, Math.min(100, (convoyHp / convoyMaxHp) * 100));
    this.hpBar.style.width = `${hpPct.toFixed(1)}%`;
    this.hpText.textContent = `${Math.ceil(convoyHp)} / ${convoyMaxHp}`;
    this.hpBar.classList.toggle('warn', hpPct <= 55 && hpPct > 25);
    this.hpBar.classList.toggle('critical', hpPct <= 25);

    const repairProgress = Math.min(1, repairElapsed / GAME_CONFIG.REPAIR_DURATION);
    const repairPct = repairProgress * 100;
    const remaining = Math.max(0, GAME_CONFIG.REPAIR_DURATION - repairElapsed);
    this.repairBar.style.width = `${repairPct.toFixed(1)}%`;
    this.repairText.textContent = `${Math.floor(repairPct)}%`;
    this.timeText.textContent = `${remaining.toFixed(1)}s`;

    this.kills.textContent = String(stats.kills);
    this.sprinterKills.textContent = String(stats.sprinterKills);

    // Offset reticle slightly above thumb during active touch aiming
    const reticleOffsetY = isTouchAiming ? -28 : 0;
    this.reticleHud.style.transform = `translate3d(${mouseX}px, ${mouseY + reticleOffsetY}px, 0)`;

    const heatVal = Math.max(0, Math.min(100, airship.heat));
    if (this.reticleHeatArc) {
      this.reticleHeatArc.setAttribute('stroke-dasharray', `${heatVal.toFixed(1)} 100`);
      const stroke = airship.overheated
        ? '#ff3b4f'
        : heatVal > 72
          ? '#ffb02e'
          : '#38f2b8';
      this.reticleHeatArc.setAttribute('stroke', stroke);
    }

    if (airship.overheated) {
      this.reticleHeatText.textContent = `过热 ${airship.overheatTimer.toFixed(1)}s`;
      this.reticleHeatText.style.color = '#ff5c72';
    } else if (heatVal > 4) {
      this.reticleHeatText.textContent = `20mm ${Math.round(heatVal)}%`;
      this.reticleHeatText.style.color = heatVal > 72 ? '#ffb02e' : '#8de8cc';
    } else {
      this.reticleHeatText.textContent = '';
    }

    const cdPct = Math.max(0, Math.min(100, airship.howitzerProgress * 100));
    if (this.reticleCdArc) {
      this.reticleCdArc.setAttribute('stroke-dasharray', `${cdPct.toFixed(1)} 100`);
      this.reticleCdArc.setAttribute(
        'stroke',
        airship.howitzerReady ? '#ffb02e' : '#5ee7ff',
      );
    }

    if (airship.howitzerReady) {
      this.reticleCdText.textContent = '105mm 就绪';
      this.reticleCdText.style.color = '#ffb02e';
    } else {
      this.reticleCdText.textContent = `${airship.howitzerCooldown.toFixed(1)}s`;
      this.reticleCdText.style.color = '#7ed9eb';
    }

    this.reticleDangerText.classList.toggle('hidden', !inDangerZone);

    // Sync mobile dynamic virtual joystick
    if (joystick.active) {
      this.touchJoystick.classList.remove('hidden');
      this.touchJoystick.style.transform = `translate3d(${joystick.originX}px, ${joystick.originY}px, 0)`;
      this.touchJoystickKnob.style.transform = `translate3d(${joystick.knobX - joystick.originX}px, ${joystick.knobY - joystick.originY}px, 0)`;
    } else {
      this.touchJoystick.classList.add('hidden');
    }

    // Sync mobile bottom-right 105mm howitzer button
    this.touchHowitzerBtn.classList.toggle('ready', airship.howitzerReady);
    this.touchHowitzerBtn.classList.toggle('cooling', !airship.howitzerReady);
    this.touchHowitzerBtn.classList.toggle('danger', inDangerZone);
    if (this.touchHowitzerRing) {
      this.touchHowitzerRing.setAttribute('stroke-dasharray', `${cdPct.toFixed(1)} 100`);
      this.touchHowitzerRing.setAttribute(
        'stroke',
        inDangerZone ? '#ff4d63' : airship.howitzerReady ? '#ffb02e' : '#5ee7ff',
      );
    }
    this.touchHowitzerLabel.textContent = airship.howitzerReady
      ? inDangerZone
        ? '误伤区'
        : '重炮'
      : `${airship.howitzerCooldown.toFixed(1)}s`;
  }

  public showResult(
    outcome: 'victory' | 'defeat',
    convoyHp: number,
    convoyMaxHp: number,
    repairProgress: number,
    stats: GameStats,
  ): void {
    const isVictory = outcome === 'victory';
    this.resultBadge.textContent = isVictory ? 'MISSION ACCOMPLISHED' : 'CONVOY DESTROYED';
    this.resultBadge.classList.toggle('victory', isVictory);
    this.resultBadge.classList.toggle('defeat', !isVictory);

    this.resultTitle.textContent = isVictory ? '任务胜利 · 抢修完成' : '任务失败 · 车队沦陷';
    this.resultDesc.textContent = isVictory
      ? '地面装甲车队已完成 90 秒抢修并成功突围撤离！'
      : '地面车队耐久归零，高空掩护行动失败。';

    this.resRepair.textContent = `${Math.floor(repairProgress * 100)}%`;
    this.resHp.textContent = `${Math.ceil(convoyHp)} / ${convoyMaxHp}`;
    this.resKills.textContent = String(stats.kills);
    this.resSprinters.textContent = String(stats.sprinterKills);
    this.resTime.textContent = `${stats.elapsedTime.toFixed(1)}s`;
    this.resFf.textContent = `${stats.friendlyFireHits} 次`;
  }
}
