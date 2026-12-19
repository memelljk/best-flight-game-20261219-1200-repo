/* Aurelia Skyways — procedural WebAudio: a puttering engine that follows
   the throttle, slipstream that follows airspeed, a two-note ring chime,
   a stall horn, touchdown thud and UI clicks. No audio files, no network. */
(function () {
  'use strict';
  var AS = window.AS;

  function AudioSynth() {
    this.ctx = null;
    this.muted = false;
  }
  AudioSynth.prototype.ensure = function () {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return; }
    var AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    var ctx = this.ctx = new AC();
    this.master = ctx.createGain();
    this.master.gain.value = this.muted ? 0 : 0.55;
    this.master.connect(ctx.destination);

    /* Engine: saw + sub oscillator through a lowpass, pitch from throttle. */
    this.engineOsc = ctx.createOscillator();
    this.engineOsc.type = 'sawtooth';
    this.engineSub = ctx.createOscillator();
    this.engineSub.type = 'square';
    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 420;
    this.engineGain = ctx.createGain();
    this.engineGain.gain.value = 0;
    this.engineOsc.connect(this.engineFilter);
    this.engineSub.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.master);
    this.engineOsc.start();
    this.engineSub.start();

    /* Wind: looped noise through a bandpass, level from airspeed. */
    var len = ctx.sampleRate * 2;
    var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    var last = 0;
    for (var i = 0; i < len; i++) {
      var white = Math.random() * 2 - 1;
      last = (last + 0.03 * white) / 1.03;
      data[i] = last * 3.2;
    }
    this.windSource = ctx.createBufferSource();
    this.windSource.buffer = buffer;
    this.windSource.loop = true;
    this.windFilter = ctx.createBiquadFilter();
    this.windFilter.type = 'bandpass';
    this.windFilter.frequency.value = 700;
    this.windFilter.Q.value = 0.55;
    this.windGain = ctx.createGain();
    this.windGain.gain.value = 0;
    this.windSource.connect(this.windFilter);
    this.windFilter.connect(this.windGain);
    this.windGain.connect(this.master);
    this.windSource.start();
  };
  AudioSynth.prototype.setMuted = function (muted) {
    this.muted = muted;
    if (this.master) this.master.gain.value = muted ? 0 : 0.55;
  };
  /* Called every frame while flying. */
  AudioSynth.prototype.updateFlight = function (plane, flying) {
    if (!this.ctx) return;
    var t = this.ctx.currentTime;
    var rpm = flying ? 26 + plane.throttle * 74 + plane.speed * 0.12 : 0;
    this.engineOsc.frequency.setTargetAtTime(rpm * 2, t, 0.08);
    this.engineSub.frequency.setTargetAtTime(rpm, t, 0.08);
    this.engineFilter.frequency.setTargetAtTime(320 + plane.throttle * 900, t, 0.1);
    this.engineGain.gain.setTargetAtTime(flying ? 0.05 + plane.throttle * 0.10 : 0, t, 0.12);
    var wind = flying && !plane.onGround ? Math.min(plane.speed / 110, 1) * 0.16 : 0;
    this.windGain.gain.setTargetAtTime(wind, t, 0.15);
    this.windFilter.frequency.setTargetAtTime(420 + plane.speed * 9, t, 0.15);
  };
  AudioSynth.prototype.tone = function (freq, dur, type, gain, delay, glideTo) {
    if (!this.ctx) return;
    var ctx = this.ctx, t = ctx.currentTime + (delay || 0);
    var osc = ctx.createOscillator(), g = ctx.createGain();
    osc.type = type || 'sine';
    osc.frequency.setValueAtTime(freq, t);
    if (glideTo) osc.frequency.exponentialRampToValueAtTime(glideTo, t + dur);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(gain || 0.16, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
    osc.connect(g); g.connect(this.master);
    osc.start(t); osc.stop(t + dur + 0.05);
  };
  AudioSynth.prototype.ringChime = function (accuracy) {
    var base = 740 + accuracy * 320;
    this.tone(base, 0.34, 'sine', 0.20);
    this.tone(base * 1.5, 0.46, 'sine', 0.17, 0.09);
    if (accuracy > 0.8) this.tone(base * 2, 0.55, 'triangle', 0.14, 0.18);
  };
  AudioSynth.prototype.stallHorn = function () {
    this.tone(392, 0.16, 'square', 0.055);
  };
  AudioSynth.prototype.thud = function (hard) {
    if (!this.ctx) return;
    var ctx = this.ctx, t = ctx.currentTime;
    var src = ctx.createBufferSource();
    var len = Math.floor(ctx.sampleRate * 0.22);
    var buffer = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buffer.getChannelData(0);
    for (var i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
    src.buffer = buffer;
    var filter = ctx.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = hard ? 300 : 180;
    var g = ctx.createGain(); g.gain.value = hard ? 0.5 : 0.28;
    src.connect(filter); filter.connect(g); g.connect(this.master);
    src.start(t);
    this.tone(hard ? 70 : 92, 0.3, 'sine', 0.22, 0, 44);
  };
  AudioSynth.prototype.click = function () { this.tone(660, 0.07, 'triangle', 0.10); };
  AudioSynth.prototype.fanfare = function () {
    var notes = [523, 659, 784, 1047];
    for (var i = 0; i < notes.length; i++) this.tone(notes[i], 0.5, 'triangle', 0.16, i * 0.13);
  };
  AS.AudioSynth = AudioSynth;
})();
