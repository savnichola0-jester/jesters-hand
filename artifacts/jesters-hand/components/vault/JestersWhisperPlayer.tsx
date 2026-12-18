import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator, Modal, Platform, ScrollView, StyleSheet, Text, TouchableOpacity, View,
} from 'react-native';
import { Feather } from '@/components/FIcon';
import { useAuth } from '@/contexts/AuthContext';
import { getProtectedFetchInfo } from '@/lib/vaultService';
import { JESTERS_WHISPER_TRACKS, VaultAudioTrack } from '@/lib/vaultAudioCatalog';
import { loadVaultAudioPosition, saveVaultAudioPosition } from '@/lib/vaultAudioPosition';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const GOLD = '#D4A853';
const CREAM = '#EDE0C4';
const MUTED = 'rgba(237,224,196,0.54)';

let NativeWebView: any = null;
if (Platform.OS !== 'web') {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  NativeWebView = require('react-native-webview').WebView;
}

type PlayerMessage = {
  type: 'ready' | 'time' | 'state' | 'error';
  currentTime?: number;
  duration?: number;
  playing?: boolean;
  message?: string;
};

function formatTime(value: number): string {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const seconds = Math.floor(value);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

function buildAudioHtml(url: string, token: string, position: number, autoplay: boolean): string {
  const safeUrl = JSON.stringify(url);
  const safeToken = JSON.stringify(token);
  const safePosition = Math.max(0, position);
  return `<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">
    <style>html,body{margin:0;background:#100f0c;color:#ede0c4;font-family:serif}body{padding:16px}
    #status{font-size:13px;letter-spacing:1px;color:#d4a853}</style></head>
    <body><div id="status">Opening the private line…</div><audio id="vaultAudio" preload="auto"></audio>
    <script>
      (function(){
        var audio=document.getElementById('vaultAudio'), status=document.getElementById('status');
        var blobUrl=null, alive=true, controller=new AbortController();
        function send(data){if(alive&&window.ReactNativeWebView)window.ReactNativeWebView.postMessage(JSON.stringify(data));}
        function report(){send({type:'time',currentTime:audio.currentTime||0,duration:Number.isFinite(audio.duration)?audio.duration:0});}
        audio.addEventListener('loadedmetadata',function(){
          if(${safePosition}>0&&Number.isFinite(audio.duration))audio.currentTime=Math.min(${safePosition},audio.duration);
          status.textContent='Private audio ready'; report(); send({type:'ready'});
          ${autoplay ? 'audio.play().catch(function(e){send({type:"error",message:e.message||"Playback could not begin"});});' : ''}
        });
        audio.addEventListener('timeupdate',report);
        audio.addEventListener('durationchange',report);
        audio.addEventListener('play',function(){send({type:'state',playing:true});});
        audio.addEventListener('pause',function(){report();send({type:'state',playing:false});});
        audio.addEventListener('ended',function(){send({type:'state',playing:false});report();});
        audio.addEventListener('error',function(){send({type:'error',message:'This recording could not be played.'});});
        window.__jesterCommand=function(command,value){
          if(command==='play')audio.play().catch(function(e){send({type:'error',message:e.message||'Playback could not begin'});});
          if(command==='pause')audio.pause();
          if(command==='seek'&&Number.isFinite(value))audio.currentTime=Math.max(0,Math.min(value,audio.duration||value));
        };
        fetch(${safeUrl},{headers:{Authorization:'Bearer '+${safeToken}},signal:controller.signal})
          .then(function(response){if(!response.ok)throw new Error('Private audio request failed ('+response.status+')');return response.blob();})
          .then(function(blob){
            if(!alive)return;
            blobUrl=URL.createObjectURL(blob); audio.src=blobUrl; audio.load();
          }).catch(function(e){if(alive){status.textContent='The private line is unavailable';send({type:'error',message:e.message||'Could not load this recording.'});}});
        window.__jesterDestroy=function(){
          alive=false;audio.pause();audio.removeAttribute('src');audio.load();
          controller.abort();
          if(blobUrl){URL.revokeObjectURL(blobUrl);blobUrl=null;}
        };
        window.addEventListener('pagehide',window.__jesterDestroy);
        window.addEventListener('beforeunload',window.__jesterDestroy);
      })();
    </script></body></html>`;
}

export default function JestersWhisperPlayer({
  visible,
  entryId,
  onClose,
}: {
  visible: boolean;
  entryId: string;
  onClose: () => void;
}) {
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const [selected, setSelected] = useState<VaultAudioTrack>(JESTERS_WHISPER_TRACKS[0]);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fetchInfo, setFetchInfo] = useState<{ url: string; token: string } | null>(null);
  const [resumeAt, setResumeAt] = useState(0);
  const [autoplayOnLoad, setAutoplayOnLoad] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const [progressWidth, setProgressWidth] = useState(1);
  const webViewRef = useRef<any>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const webBlobRef = useRef<string | null>(null);
  const currentTimeRef = useRef(0);
  const selectedRef = useRef(selected);
  const desiredPlaying = useRef(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  selectedRef.current = selected;
  currentTimeRef.current = currentTime;

  const saveNow = useCallback(async (track = selectedRef.current, seconds = currentTimeRef.current) => {
    if (!user) return;
    if (saveTimer.current) {
      clearTimeout(saveTimer.current);
      saveTimer.current = null;
    }
    await saveVaultAudioPosition(user.uid, entryId, track.id, seconds).catch(() => {});
  }, [user, entryId]);

  const closeAndSave = useCallback(async () => {
    await saveNow(selectedRef.current, currentTimeRef.current);
    desiredPlaying.current = false;
    setPlaying(false);
    onClose();
  }, [saveNow, onClose]);

  const updateTime = useCallback((seconds: number) => {
    if (!Number.isFinite(seconds) || seconds < 0) return;
    currentTimeRef.current = seconds;
    setCurrentTime(seconds);
    if (!user) return;
    if (!saveTimer.current) {
      saveTimer.current = setTimeout(() => {
        const latestTrack = selectedRef.current;
        void saveVaultAudioPosition(user.uid, entryId, latestTrack.id, currentTimeRef.current).catch(() => {});
        saveTimer.current = null;
      }, 4500);
    }
  }, [user, entryId]);

  useEffect(() => () => {
    if (Platform.OS !== 'web') {
      webViewRef.current?.injectJavaScript('window.__jesterDestroy&&window.__jesterDestroy();true;');
    }
  }, [selected.id, visible]);

  const handleMessage = useCallback((event: any) => {
    try {
      const message = JSON.parse(event.nativeEvent.data) as PlayerMessage;
      if (message.type === 'time') {
        if (typeof message.duration === 'number') setDuration(message.duration);
        if (typeof message.currentTime === 'number') updateTime(message.currentTime);
      } else if (message.type === 'state') {
        const next = !!message.playing;
        setPlaying(next);
        desiredPlaying.current = next;
        if (!next) void saveNow();
      } else if (message.type === 'ready') {
        setLoading(false);
        setError(null);
      } else if (message.type === 'error') {
        setLoading(false);
        setPlaying(false);
        setError(message.message || 'This recording could not be loaded.');
      }
    } catch {
      setError('The private player returned an unreadable response.');
      setLoading(false);
    }
  }, [saveNow, updateTime]);

  useEffect(() => {
    if (!visible || !user || !selected.available) {
      setFetchInfo(null);
      return;
    }
    let alive = true;
    setLoading(true);
    setError(null);
    setPlaying(false);
    setDuration(0);
    setCurrentTime(0);
    currentTimeRef.current = 0;
    setFetchInfo(null);
    Promise.all([
      getProtectedFetchInfo(`vault/${entryId}/audio/${selected.id}.mp3`, 'replit'),
      loadVaultAudioPosition(user.uid, entryId, selected.id),
    ]).then(([info, position]) => {
      if (!alive) return;
      setResumeAt(position);
      setAutoplayOnLoad(desiredPlaying.current);
      setFetchInfo(info);
    }).catch(errorValue => {
      if (!alive) return;
      setLoading(false);
      setError(errorValue instanceof Error ? errorValue.message : 'Could not open this recording.');
    });
    return () => { alive = false; };
  }, [visible, user, entryId, selected.id, selected.available, retryNonce]);

  useEffect(() => {
    if (Platform.OS !== 'web' || !visible || !fetchInfo || !selected.available) return;
    let alive = true;
    const audio = document.createElement('audio');
    audio.preload = 'auto';
    audioRef.current = audio;
    const trackForAudio = selected;
    const onTime = () => updateTime(audio.currentTime || 0);
    const onDuration = () => setDuration(Number.isFinite(audio.duration) ? audio.duration : 0);
    const onPlay = () => { setPlaying(true); desiredPlaying.current = true; };
    const onPause = () => {
      setPlaying(false);
      desiredPlaying.current = false;
      void saveNow(trackForAudio, audio.currentTime || 0);
    };
    const onError = () => { setLoading(false); setError('This recording could not be played.'); };
    audio.addEventListener('loadedmetadata', () => {
      if (!alive) return;
      if (resumeAt > 0 && Number.isFinite(audio.duration)) audio.currentTime = Math.min(resumeAt, audio.duration);
      setLoading(false);
      if (autoplayOnLoad) void audio.play().catch(() => setError('Playback could not begin.'));
    });
    audio.addEventListener('timeupdate', onTime);
    audio.addEventListener('durationchange', onDuration);
    audio.addEventListener('play', onPlay);
    audio.addEventListener('pause', onPause);
    audio.addEventListener('error', onError);
    fetch(fetchInfo.url, { headers: { Authorization: `Bearer ${fetchInfo.token}` } })
      .then(response => {
        if (!response.ok) throw new Error(`Private audio request failed (${response.status})`);
        return response.blob();
      })
      .then(blob => {
        if (!alive) return;
        const objectUrl = URL.createObjectURL(blob);
        webBlobRef.current = objectUrl;
        audio.src = objectUrl;
        audio.load();
      })
      .catch(errorValue => {
        if (!alive) return;
        setLoading(false);
        setError(errorValue instanceof Error ? errorValue.message : 'Could not load this recording.');
      });
    return () => {
      alive = false;
      audio.removeEventListener('timeupdate', onTime);
      audio.removeEventListener('durationchange', onDuration);
      audio.removeEventListener('play', onPlay);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('error', onError);
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (webBlobRef.current) URL.revokeObjectURL(webBlobRef.current);
      webBlobRef.current = null;
      audioRef.current = null;
    };
  }, [visible, fetchInfo, selected, resumeAt, autoplayOnLoad, updateTime, saveNow]);

  useEffect(() => () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
  }, []);

  const html = useMemo(() => fetchInfo
    ? buildAudioHtml(fetchInfo.url, fetchInfo.token, resumeAt, autoplayOnLoad)
    : '', [fetchInfo, resumeAt, autoplayOnLoad]);

  const command = useCallback((name: 'play' | 'pause' | 'seek', value?: number) => {
    if (Platform.OS === 'web') {
      const audio = audioRef.current;
      if (!audio) return;
      if (name === 'play') void audio.play().catch(() => setError('Playback could not begin.'));
      if (name === 'pause') audio.pause();
      if (name === 'seek') audio.currentTime = Math.max(0, Math.min(value ?? 0, audio.duration || value || 0));
      return;
    }
    webViewRef.current?.injectJavaScript(`window.__jesterCommand&&window.__jesterCommand(${JSON.stringify(name)},${JSON.stringify(value ?? null)});true;`);
  }, []);

  const chooseTrack = useCallback(async (track: VaultAudioTrack) => {
    if (!track.available) return;
    if (track.id === selectedRef.current.id) {
      if (desiredPlaying.current) {
        desiredPlaying.current = false;
        command('pause');
      } else {
        desiredPlaying.current = true;
        if (fetchInfo) command('play');
        else setAutoplayOnLoad(true);
      }
      return;
    }
    await saveNow(selectedRef.current, currentTimeRef.current);
    desiredPlaying.current = true;
    setAutoplayOnLoad(true);
    setSelected(track);
  }, [command, fetchInfo, saveNow]);

  const seekTo = useCallback((seconds: number) => {
    const target = Math.max(0, Math.min(seconds, duration || seconds));
    command('seek', target);
    updateTime(target);
  }, [command, duration, updateTime]);

  const handleProgressPress = useCallback((event: any) => {
    if (duration <= 0) return;
    const x = event.nativeEvent.locationX;
    seekTo(duration * Math.max(0, Math.min(1, x / progressWidth)));
  }, [duration, progressWidth, seekTo]);

  const progress = duration > 0 ? Math.min(currentTime / duration, 1) : 0;

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={() => { void closeAndSave(); }}>
      <View style={styles.overlay}>
        <View style={[styles.sheet, { paddingTop: Math.max(insets.top, 16), paddingBottom: Math.max(insets.bottom, 18) }]}>
          <View style={styles.topline}>
            <View style={styles.kickerWrap}>
              <Feather name="lock" size={12} color={GOLD} />
              <Text style={styles.kicker}>THE VAULT · PRIVATE LISTENING</Text>
            </View>
            <TouchableOpacity
              testID="jester-audio-close"
              accessibilityRole="button"
              accessibilityLabel="Close audiobook player"
              onPress={() => { void closeAndSave(); }}
              style={styles.closeButton}
            >
              <Feather name="x" size={22} color={CREAM} />
            </TouchableOpacity>
          </View>

          <Text style={styles.title}>Jester's Whisper</Text>
          <Text style={styles.subtitle}>A listening companion for the 54 Shadows.</Text>

          <View style={styles.nowPlaying}>
            <View style={styles.recordArt}>
              <Feather name="headphones" size={25} color={GOLD} />
              <View style={styles.recordLine} />
            </View>
            <View style={styles.trackInfo}>
              <Text style={styles.nowLabel}>NOW IN THE ROOM</Text>
              <Text style={styles.trackTitle} numberOfLines={2}>{selected.title}</Text>
              <Text style={styles.playbackStatus}>
                {error ? 'PRIVATE LINE INTERRUPTED' : loading ? 'OPENING PRIVATE LINE' : playing ? 'LISTENING' : 'READY WHEN YOU ARE'}
              </Text>
            </View>
          </View>

          {Platform.OS === 'web'
            ? <View accessibilityElementsHidden style={styles.hiddenAudio} />
            : NativeWebView && fetchInfo
              ? <NativeWebView
                  key={`${entryId}:${selected.id}`}
                  ref={webViewRef}
                  source={{ html }}
                  originWhitelist={['*']}
                  javaScriptEnabled
                  domStorageEnabled
                  allowsInlineMediaPlayback
                  mediaPlaybackRequiresUserAction={false}
                  setSupportMultipleWindows={false}
                  onMessage={handleMessage}
                  onLoadStart={() => setLoading(true)}
                  onError={() => { setLoading(false); setError('The private player could not start.'); }}
                  style={styles.webView}
                />
              : null}

          <View style={styles.controls}>
            <TouchableOpacity
              testID="jester-audio-back-15"
              accessibilityRole="button"
              accessibilityLabel="Go back 15 seconds"
              onPress={() => seekTo(currentTime - 15)}
              style={styles.skipButton}
            >
              <Feather name="rotate-ccw" size={19} color={CREAM} />
              <Text style={styles.skipText}>15</Text>
            </TouchableOpacity>
            <TouchableOpacity
              testID="jester-audio-toggle"
              accessibilityRole="button"
              accessibilityLabel={playing ? 'Pause audiobook' : 'Play audiobook'}
              onPress={() => { void chooseTrack(selected); }}
              style={styles.mainPlay}
            >
              {loading ? <ActivityIndicator color="#19150d" /> : <Feather name={playing ? 'pause' : 'play'} size={22} color="#19150d" />}
            </TouchableOpacity>
            <TouchableOpacity
              testID="jester-audio-forward-15"
              accessibilityRole="button"
              accessibilityLabel="Go forward 15 seconds"
              onPress={() => seekTo(currentTime + 15)}
              style={styles.skipButton}
            >
              <Feather name="rotate-cw" size={19} color={CREAM} />
              <Text style={styles.skipText}>15</Text>
            </TouchableOpacity>
          </View>
          <TouchableOpacity
            testID="jester-audio-seek"
            accessibilityRole="adjustable"
            accessibilityLabel={`Playback position ${formatTime(currentTime)} of ${formatTime(duration)}`}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={event => seekTo(currentTime + (event.nativeEvent.actionName === 'increment' ? 15 : -15))}
            onLayout={event => setProgressWidth(Math.max(1, event.nativeEvent.layout.width))}
            onPress={handleProgressPress}
            style={styles.progressTrack}
          >
            <View style={[styles.progressFill, { width: `${progress * 100}%` }]} />
          </TouchableOpacity>
          <View style={styles.timeRow}>
            <Text style={styles.timeText}>{formatTime(currentTime)}</Text>
            <Text style={styles.timeText}>{formatTime(duration)}</Text>
          </View>
          {error ? (
            <View style={styles.errorRow} accessibilityRole="alert">
              <Feather name="alert-circle" size={14} color="#d8886b" />
              <Text style={styles.errorText}>{error}</Text>
              <TouchableOpacity testID="jester-audio-retry" accessibilityRole="button" onPress={() => {
                setError(null);
                setFetchInfo(null);
                setRetryNonce(value => value + 1);
              }}>
                <Text style={styles.retryText}>RETRY</Text>
              </TouchableOpacity>
            </View>
          ) : null}

          <View style={styles.listHeader}>
            <Text style={styles.listTitle}>THE RECORDINGS</Text>
            <Text style={styles.listCount}>01 — 46</Text>
          </View>
          <ScrollView
            style={styles.trackList}
            contentContainerStyle={styles.trackListContent}
            showsVerticalScrollIndicator={false}
          >
            {JESTERS_WHISPER_TRACKS.map((track, index) => {
              const active = track.id === selected.id;
              return (
                <TouchableOpacity
                  key={track.id}
                  testID={`jester-audio-track-${track.id}`}
                  accessibilityRole="button"
                  accessibilityLabel={track.available
                    ? `${playing && active ? 'Pause' : 'Play'} ${track.title}`
                    : `${track.title}, coming soon`}
                  accessibilityState={{ disabled: !track.available, selected: active }}
                  disabled={!track.available}
                  onPress={() => { void chooseTrack(track); }}
                  style={[styles.trackRow, active && styles.trackRowActive, !track.available && styles.trackRowDisabled]}
                >
                  <View style={[styles.trackNumber, active && styles.trackNumberActive]}>
                    {active && playing
                      ? <Feather name="volume-2" size={13} color="#19150d" />
                      : <Text style={[styles.numberText, active && styles.numberTextActive]}>{String(index + 1).padStart(2, '0')}</Text>}
                  </View>
                  <View style={styles.trackCopy}>
                    <Text style={[styles.trackRowTitle, active && styles.trackRowTitleActive]} numberOfLines={2}>{track.title}</Text>
                    {!track.available
                      ? <Text style={styles.comingSoon}>COMING SOON</Text>
                      : active && loading
                        ? <Text style={styles.trackMeta}>LOADING</Text>
                        : active
                          ? <Text style={styles.trackMeta}>{playing ? 'NOW PLAYING' : 'SELECTED'}</Text>
                          : null}
                  </View>
                  {track.available
                    ? <Feather name={active && playing ? 'pause' : 'play'} size={16} color={active ? GOLD : MUTED} />
                    : <Feather name="lock" size={13} color="rgba(212,168,83,0.32)" />}
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  overlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.82)' },
  sheet: {
    height: '94%', backgroundColor: '#11100d', borderTopLeftRadius: 22, borderTopRightRadius: 22,
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.3)', paddingHorizontal: 20,
  },
  topline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  kickerWrap: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  kicker: { color: 'rgba(212,168,83,0.78)', fontSize: 10, letterSpacing: 1.7, fontFamily: 'Cinzel_700Bold' },
  closeButton: { padding: 5 },
  title: { color: CREAM, fontSize: 29, lineHeight: 36, fontFamily: 'Cinzel_700Bold', marginTop: 11 },
  subtitle: { color: MUTED, fontSize: 13, marginTop: 2, marginBottom: 18 },
  nowPlaying: {
    flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderBottomWidth: 1,
    borderColor: 'rgba(212,168,83,0.18)', paddingVertical: 15, gap: 14,
  },
  recordArt: {
    width: 62, height: 62, borderRadius: 12, backgroundColor: '#201b12',
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.43)', justifyContent: 'center', alignItems: 'center',
  },
  recordLine: { position: 'absolute', left: 9, right: 9, bottom: 10, height: 1, backgroundColor: 'rgba(212,168,83,0.5)' },
  trackInfo: { flex: 1 },
  nowLabel: { color: 'rgba(212,168,83,0.72)', fontSize: 9, letterSpacing: 1.3, fontFamily: 'Cinzel_700Bold' },
  trackTitle: { color: CREAM, fontSize: 16, fontFamily: 'Cinzel_700Bold', marginTop: 4 },
  playbackStatus: { color: MUTED, fontSize: 9, letterSpacing: 1.2, marginTop: 4 },
  webView: { position: 'absolute', width: 1, height: 1, opacity: 0, top: -2, left: -2 },
  hiddenAudio: { position: 'absolute', width: 1, height: 1, opacity: 0, top: -2, left: -2 },
  controls: { flexDirection: 'row', justifyContent: 'center', alignItems: 'center', gap: 31, paddingTop: 15, paddingBottom: 12 },
  skipButton: { width: 42, height: 42, justifyContent: 'center', alignItems: 'center' },
  skipText: { color: CREAM, fontSize: 9, position: 'absolute', top: 17, fontFamily: 'Cinzel_700Bold' },
  mainPlay: {
    width: 54, height: 54, borderRadius: 27, backgroundColor: GOLD, alignItems: 'center', justifyContent: 'center',
  },
  progressTrack: { height: 14, justifyContent: 'center', overflow: 'hidden' },
  progressFill: { height: 3, backgroundColor: GOLD, borderRadius: 2 },
  timeRow: { flexDirection: 'row', justifyContent: 'space-between', marginTop: 2 },
  timeText: { color: MUTED, fontSize: 10, fontVariant: ['tabular-nums'] },
  errorRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 7 },
  errorText: { color: '#dca18a', flex: 1, fontSize: 11 },
  retryText: { color: GOLD, fontSize: 10, letterSpacing: 1, padding: 6, fontFamily: 'Cinzel_700Bold' },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 13, paddingBottom: 9, borderBottomWidth: 1, borderColor: 'rgba(212,168,83,0.2)' },
  listTitle: { color: GOLD, fontSize: 11, letterSpacing: 1.5, fontFamily: 'Cinzel_700Bold' },
  listCount: { color: 'rgba(212,168,83,0.5)', fontSize: 9, letterSpacing: 1.1 },
  trackList: { flex: 1 },
  trackListContent: { paddingBottom: 16 },
  trackRow: { minHeight: 54, borderBottomWidth: 1, borderColor: 'rgba(237,224,196,0.08)', flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 3, paddingVertical: 8 },
  trackRowActive: { backgroundColor: 'rgba(212,168,83,0.08)' },
  trackRowDisabled: { opacity: 0.5 },
  trackNumber: { width: 27, height: 27, alignItems: 'center', justifyContent: 'center', borderRadius: 14, borderWidth: 1, borderColor: 'rgba(212,168,83,0.22)' },
  trackNumberActive: { backgroundColor: GOLD, borderColor: GOLD },
  numberText: { color: 'rgba(237,224,196,0.55)', fontSize: 9, fontVariant: ['tabular-nums'] },
  numberTextActive: { color: '#19150d', fontFamily: 'Cinzel_700Bold' },
  trackCopy: { flex: 1 },
  trackRowTitle: { color: 'rgba(237,224,196,0.76)', fontSize: 13, lineHeight: 18 },
  trackRowTitleActive: { color: CREAM, fontFamily: 'Cinzel_700Bold' },
  trackMeta: { color: GOLD, fontSize: 8, letterSpacing: 1.1, marginTop: 3 },
  comingSoon: { color: 'rgba(212,168,83,0.53)', fontSize: 8, letterSpacing: 1.1, marginTop: 3 },
});
