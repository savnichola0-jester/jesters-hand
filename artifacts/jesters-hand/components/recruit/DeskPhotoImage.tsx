import React, { useEffect, useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import { DeskPhotoAdjustment, deskPhotoGeometry } from '@/lib/deskPhotoLayout';

/** Shared by the editor's crop window, preview, thumbnails and published posts. */
export default function DeskPhotoImage({ uri, adjustment }: {
  uri: string; adjustment?: DeskPhotoAdjustment;
}) {
  const [frame, setFrame] = useState({ width: 0, height: 0 });
  const [source, setSource] = useState({ uri: '', width: 0, height: 0 });
  useEffect(() => {
    let live = true;
    Image.getSize(uri, (width, height) => {
      if (live) setSource({ uri, width, height });
    }, () => { if (live) setSource({ uri: '', width: 0, height: 0 }); });
    return () => { live = false; };
  }, [uri]);
  const ready = source.uri === uri && frame.width > 0 && frame.height > 0;
  return (
    <View pointerEvents="none" style={styles.frame} onLayout={event => setFrame(event.nativeEvent.layout)}>
      <Image
        source={{ uri }}
        resizeMode="cover"
        style={ready
          ? [styles.image, deskPhotoGeometry(frame.width, frame.height, source.width, source.height, adjustment)]
          : StyleSheet.absoluteFill}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { ...StyleSheet.absoluteFillObject, overflow: 'hidden' },
  image: { position: 'absolute' },
});
