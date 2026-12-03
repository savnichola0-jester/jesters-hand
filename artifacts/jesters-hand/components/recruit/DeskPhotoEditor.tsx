import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Image, PanResponder, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native';
import { DeskPhotoKey, getRecruitPhotoUri } from '@/lib/recruitService';
import { DESK_PHOTO_ASPECTS, DeskPhotoAdjustment, deskPhotoGeometry, normalizeDeskPhotoAdjustment } from '@/lib/deskPhotoLayout';
import { BUTTON_ACCENT, BUTTON_ACCENT_SOFT } from '@/lib/buttonAccent';
import DeskPhotoImage from './DeskPhotoImage';

export default function DeskPhotoEditor({
  field, path, initial, onApply, onCancel, onReplace, onRemove,
}: {
  field: DeskPhotoKey;
  path: string;
  initial?: DeskPhotoAdjustment;
  onApply: (value: DeskPhotoAdjustment) => void;
  onCancel: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const [adjustment, setAdjustment] = useState(() => normalizeDeskPhotoAdjustment(initial));
  const [image, setImage] = useState<{ uri: string; width: number; height: number } | null>(null);
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [error, setError] = useState<string | null>(null);
  const latest = useRef(adjustment);
  latest.current = adjustment;
  const start = useRef(adjustment);
  useEffect(() => {
    let live = true;
    getRecruitPhotoUri(path).then(uri => {
      Image.getSize(uri, (width, height) => {
        if (live) setImage({ uri, width, height });
      }, () => { if (live) setError('The photo could not be opened. Try replacing it.'); });
    }).catch(() => { if (live) setError('The photo could not be opened. Try replacing it.'); });
    return () => { live = false; };
  }, [path]);

  const responder = useMemo(() => PanResponder.create({
    onStartShouldSetPanResponder: () => !!image,
    onMoveShouldSetPanResponder: () => !!image,
    onPanResponderGrant: () => { start.current = latest.current; },
    onPanResponderMove: (_, gesture) => {
      if (!image || !frame.width) return;
      const geometry = deskPhotoGeometry(frame.width, frame.height, image.width, image.height, start.current);
      const overflowX = (geometry.width - frame.width) / 2;
      const overflowY = (geometry.height - frame.height) / 2;
      setAdjustment(normalizeDeskPhotoAdjustment({
        ...start.current,
        x: overflowX > 0.5 ? start.current.x + gesture.dx / overflowX : 0,
        y: overflowY > 0.5 ? start.current.y + gesture.dy / overflowY : 0,
      }));
    },
  }), [image, frame.width, frame.height]);

  const change = (patch: Partial<DeskPhotoAdjustment>) =>
    setAdjustment(current => normalizeDeskPhotoAdjustment({ ...current, ...patch }));
  const control = (label: string, onPress: () => void, disabled = false) => (
    <TouchableOpacity
      accessibilityRole="button" accessibilityLabel={label} testID={`desk-photo-${label.toLowerCase().replace(/\W+/g, '-')}`}
      onPress={onPress} disabled={disabled} style={[s.button, disabled && s.disabled]}
    ><Text style={s.buttonText}>{label}</Text></TouchableOpacity>
  );

  return (
    <View style={s.backdrop}>
      <ScrollView contentContainerStyle={s.panel} bounces={false}>
        <Text style={s.title}>ADJUST PHOTO</Text>
        <Text style={s.copy}>Drag to reposition. Resize to crop inside the existing frame. The newspaper layout stays unchanged.</Text>
        <View
          testID="desk-photo-crop-window"
          style={[s.crop, { aspectRatio: DESK_PHOTO_ASPECTS[field] ?? 1.55 }]}
          onLayout={event => setFrame(event.nativeEvent.layout)}
          {...responder.panHandlers}
        >
          {image ? <DeskPhotoImage uri={image.uri} adjustment={adjustment} />
            : error ? <Text style={s.copy}>{error}</Text> : <ActivityIndicator color={BUTTON_ACCENT} />}
        </View>
        <Text testID="desk-photo-framing-value" style={s.copy}>
          Size {Math.round(adjustment.zoom * 100)}% · Horizontal {Math.round(adjustment.x * 100)} · Vertical {Math.round(adjustment.y * 100)}
        </Text>
        <View style={s.row}>
          {control('Smaller', () => change({ zoom: latest.current.zoom - 0.1 }), !image || adjustment.zoom <= 1)}
          {control('Larger', () => change({ zoom: latest.current.zoom + 0.1 }), !image || adjustment.zoom >= 4)}
          {control('Reset crop', () => setAdjustment(normalizeDeskPhotoAdjustment(null)), !image)}
        </View>
        <View style={s.row}>
          {control('Move left', () => change({ x: latest.current.x - 0.1 }), !image)}
          {control('Move right', () => change({ x: latest.current.x + 0.1 }), !image)}
        </View>
        <View style={s.row}>
          {control('Move up', () => change({ y: latest.current.y - 0.1 }), !image)}
          {control('Move down', () => change({ y: latest.current.y + 0.1 }), !image)}
        </View>
        <View style={s.row}>
          {control('Replace photo', onReplace)}
          {control('Remove photo', onRemove)}
        </View>
        <View style={s.row}>
          {control('Cancel adjustment', onCancel)}
          {control('Apply photo', () => onApply(adjustment), !image)}
        </View>
        <Text style={s.copy}>Apply, then Save Draft or Publish to save this framing with the post. Original photo quality is preserved.</Text>
      </ScrollView>
    </View>
  );
}

const s = StyleSheet.create({
  backdrop: { ...StyleSheet.absoluteFillObject, zIndex: 25, backgroundColor: '#0B0906' },
  panel: { padding: 16, gap: 12, flexGrow: 1, justifyContent: 'center', width: '100%', maxWidth: 724, alignSelf: 'center' },
  title: { color: '#EDE0C4', fontFamily: 'Cinzel_600SemiBold', fontSize: 16, textAlign: 'center' },
  copy: { color: '#EDE0C4', fontFamily: 'Inter_400Regular', fontSize: 12, textAlign: 'center', lineHeight: 18 },
  crop: { width: '100%', borderWidth: 1, borderColor: BUTTON_ACCENT, overflow: 'hidden', justifyContent: 'center' },
  row: { flexDirection: 'row', gap: 8 },
  button: { flex: 1, minHeight: 44, padding: 8, justifyContent: 'center', alignItems: 'center', borderWidth: 1, borderColor: BUTTON_ACCENT, backgroundColor: BUTTON_ACCENT_SOFT, borderRadius: 6 },
  buttonText: { color: BUTTON_ACCENT, fontFamily: 'Cinzel_700Bold', fontSize: 10, textAlign: 'center' },
  disabled: { opacity: 0.42 },
});
