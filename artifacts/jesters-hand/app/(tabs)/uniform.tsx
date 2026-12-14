// ── Uniform screen ────────────────────────────────────────────────────────────
// Member-only "Armory" catalog. Cards are display-only; this screen does not
// offer store checkout or ask admins to invent product prices.
//
// Three views inside the same folder chrome used by Vault / Chamber / Recruit:
//   • Landing  — title, tagline, Enter the Armory / View Issued Equipment
//   • Armory   — image-led numbered collections. Products are stocked by the
//                admin (Firestore `armoryProducts`, admin-only writes);
//                photos live in private Storage fetched with the caller's ID
//                token — never a public/tokenized URL.
//   • Locker   — Issue Locker: personal record of everything issued
//                (issuedItems/{uid}/records — admin writes, owner reads)

import React, { useEffect, useMemo, useState } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Image, ImageBackground, ScrollView,
  Platform, Modal, ActivityIndicator, Alert, KeyboardAvoidingView,
} from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as ImagePicker from 'expo-image-picker';
import { Feather } from '@/components/FIcon';
import WhisperNavIcon from '@/components/WhisperNavIcon';
import BellNavIcon from '@/components/BellNavIcon';
import { useAuth } from '@/contexts/AuthContext';
import { BUTTON_ACCENT, BUTTON_ACCENT_SOFT } from '@/lib/buttonAccent';
import { getAllMembers } from '@/lib/ticketService';
import {
  LOCKER_KINDS, LockerKind, IssuedRecord,
  listenIssuedRecords, issueItem, deleteIssuedRecord, formatIssuedTimestamp,
} from '@/lib/issuedService';
import { confirmAction, showAlert } from '@/lib/confirm';
import {
  ArmoryCategory, ArmoryProduct, ArmoryPhotoPick, ARMORY_CATEGORIES,
  listenArmoryProducts, addArmoryProduct, updateArmoryProduct, deleteArmoryProduct,
} from '@/lib/armoryService';
import { fetchProtectedImage, ProtectedImageHandle } from '@/lib/vaultService';
import { MARBLE_TEXT_SHADOW } from '@/lib/legibility';
import { BloodDrip } from '@/components/BloodDrip';

const NAV_DAGGER = require('../../assets/images/nav_dagger.png');
const NAV_CARDS  = require('../../assets/images/nav_cards.png');
const MARBLE     = require('../../assets/images/wood_bg.png');
const UNIFORM_EMBLEM = require('../../assets/images/uniform_emblem.png');

const NAV_H = 52;
const SIDE  = 16;
const TAB_H = 40;
const CREAM = '#EDE0C4';
const GOLD  = '#D4A853';

type ArmoryView = 'landing' | 'armory' | 'locker';

// Catalog labels keep the existing Firestore category values stable while
// presenting the Armory's six numbered collections.
export const CATEGORY_DISPLAY: Record<string, string> = {
  Apparel: 'Uniforms',
  Accessories: 'Issued Gear',
  Books: 'Issued Books',
  'Art Prints': 'Archives',
  Other: 'Additional Equipment',
  Figurines: 'Figurines',
  Stickers: 'Stickers',
  Posters: 'Posters',
};

const AUTHOR_ART_CATEGORIES: ArmoryCategory[] = ['Figurines', 'Stickers', 'Posters'];
type ArmoryFilter = 'All' | 'Author Art' | ArmoryCategory;
const ARMORY_FILTERS: ArmoryFilter[] = [
  'All', 'Books', 'Apparel', 'Accessories', 'Art Prints', 'Other', 'Author Art',
];
const ARMORY_SECTIONS: {
  id: string;
  number: string;
  title: string;
  category: ArmoryCategory | 'Author Art';
  icon: string;
  slots: { category: ArmoryCategory; title: string; icon: string }[];
}[] = [
  { id: 'books', number: '01', title: 'The books', category: 'Books', icon: 'file-text',
    slots: [{ category: 'Books', title: 'Issued Books', icon: 'file-text' }] },
  { id: 'apparel', number: '02', title: 'The uniforms', category: 'Apparel', icon: 'user',
    slots: [{ category: 'Apparel', title: 'Uniforms', icon: 'user' }] },
  { id: 'accessories', number: '03', title: 'Issued gear', category: 'Accessories', icon: 'award',
    slots: [{ category: 'Accessories', title: 'Issued Gear', icon: 'award' }] },
  { id: 'archives', number: '04', title: 'The archives', category: 'Art Prints', icon: 'image',
    slots: [{ category: 'Art Prints', title: 'Archives', icon: 'image' }] },
  { id: 'other', number: '05', title: 'Additional equipment', category: 'Other', icon: 'check-square',
    slots: [{ category: 'Other', title: 'Additional Equipment', icon: 'check-square' }] },
  { id: 'author-art', number: '06', title: 'Author Art', category: 'Author Art', icon: 'image',
    slots: [
      { category: 'Figurines', title: 'Figurines', icon: 'award' },
      { category: 'Stickers', title: 'Stickers', icon: 'image' },
      { category: 'Posters', title: 'Posters', icon: 'image' },
    ] },
];

type MemberLite = { uid: string; label: string };

// ── Protected product photo ───────────────────────────────────────────────────
// Pulls its image through authenticated Storage (no public URL) and releases
// the backing temp file / object URL when unmounted.
function ProductPhoto({ path, style }: { path?: string; style: any }) {
  const [uri, setUri] = useState<string | null>(null);
  useEffect(() => {
    setUri(null);
    if (!path) return;
    let alive = true;
    let handle: ProtectedImageHandle | null = null;
    fetchProtectedImage(path, 'image/jpeg')
      .then(h => {
        if (!alive) { h.release(); return; }
        handle = h;
        setUri(h.uri);
      })
      .catch(() => {});
    return () => { alive = false; handle?.release(); };
  }, [path]);
  if (!path) {
    return (
      <View style={[style, st.photoFallback]}>
        <Feather name="image" size={20} color="rgba(212,168,83,0.4)" />
      </View>
    );
  }
  if (!uri) {
    return (
      <View style={[style, st.photoFallback]}>
        <ActivityIndicator size="small" color="rgba(212,168,83,0.5)" />
      </View>
    );
  }
  return <Image source={{ uri }} style={style} resizeMode="cover" {...(Platform.OS === 'web' ? { draggable: false } : {})} />;
}

function ComingSoonCard({ label, icon }: { label: string; icon: string }) {
  return (
    <View style={st.comingCard} accessibilityLabel={`${label}, coming soon`}>
      <View style={st.comingFrameOuter}>
        <ImageBackground
          source={MARBLE}
          style={st.comingArtwork}
          imageStyle={st.comingArtworkTexture}
          resizeMode="cover"
        >
          <View style={st.comingCornerTop}>
            <Text style={st.comingCornerCode}>54</Text>
            <View style={st.comingCornerRule} />
            <Text style={st.comingCornerCode}>AT</Text>
          </View>
          <View style={st.comingMedallion}>
            <Feather name={icon as any} size={42} color="rgba(212,168,83,0.88)" />
          </View>
          <Text style={st.comingLabel}>{label.toUpperCase()}</Text>
          <View style={st.comingBottomRule} />
          <Text style={st.comingSoon}>COMING SOON</Text>
        </ImageBackground>
      </View>
      <View style={st.comingCardFooter}>
        <Text style={st.comingFooterTitle}>{label}</Text>
        <Text style={st.comingFooterMeta}>NO LISTING YET</Text>
      </View>
    </View>
  );
}

interface FormState {
  productId: string | null;        // null = new product
  name: string;
  price: string;
  category: ArmoryCategory;
  description: string;
  artifact: boolean;
  photo: ArmoryPhotoPick | null;   // newly picked photo (replaces existing)
  existingPhotoPath?: string;
  shopifyHandle: string;           // preserve legacy linkage when editing existing records
}

const emptyForm = (): FormState => ({
  productId: null, name: '', price: '', category: 'Apparel',
  description: '', artifact: false, photo: null, shopifyHandle: '',
});

export default function UniformScreen() {
  const insets = useSafeAreaInsets();
  const topInset = Platform.OS === 'web' ? 50 : insets.top;
  const navBottom = topInset + NAV_H;
  const params = useLocalSearchParams<{ view?: string }>();
  // Deep link (e.g. issued-item notification) can open a specific view.
  const paramView = typeof params.view === 'string' ? params.view : undefined;
  const [view, setView] = useState<ArmoryView>(
    paramView && (['armory', 'locker'] as string[]).includes(paramView)
      ? (paramView as ArmoryView)
      : 'landing',
  );
  useEffect(() => {
    if (paramView && (['armory', 'locker'] as string[]).includes(paramView)) {
      setView(paramView as ArmoryView);
    }
  }, [paramView]);
  const { user, isAdmin } = useAuth();

  // ── Armory: product catalog ──
  const [products, setProducts] = useState<ArmoryProduct[]>([]);
  const [form, setForm] = useState<FormState | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    return listenArmoryProducts(setProducts, () => {});
  }, [user]);

  // Filter pills map to the six visual collections below. Existing product
  // documents stay in place; only their category determines their section.
  const [catFilter, setCatFilter] = useState<ArmoryFilter>('All');
  const visibleSections = catFilter === 'All'
    ? ARMORY_SECTIONS
    : ARMORY_SECTIONS.filter(section => section.category === catFilter);
  const productsFor = (category: ArmoryCategory) =>
    products.filter(product => product.category === category);

  const openAdd = () => setForm(emptyForm());
  const openEdit = (p: ArmoryProduct) => setForm({
    productId: p.id, name: p.name, price: p.price, category: p.category,
    description: p.description ?? '', artifact: p.artifact, photo: null,
    existingPhotoPath: p.photoPath, shopifyHandle: p.shopifyHandle ?? '',
  });

  const pickPhoto = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ['images'], quality: 0.85,
    });
    if (res.canceled || !res.assets?.[0]) return;
    const a = res.assets[0];
    setForm(f => f ? { ...f, photo: { uri: a.uri, mimeType: a.mimeType ?? 'image/jpeg' } } : f);
  };

  const saveForm = async () => {
    if (!form || !user || saving) return;
    if (!form.name.trim()) { showAlert('Missing name', 'Every piece of equipment needs a name.'); return; }
    if (!form.photo && !form.existingPhotoPath) {
      showAlert('Image required', 'Choose an image before adding this Armory item.');
      return;
    }
    setSaving(true);
    try {
      const input = {
        name: form.name, price: form.price, category: form.category,
        description: form.description, artifact: form.artifact,
        shopifyHandle: form.shopifyHandle,
      };
      if (form.productId) {
        const existing = products.find(p => p.id === form.productId);
        if (existing) await updateArmoryProduct(existing, input, form.photo);
      } else {
        await addArmoryProduct(user.uid, input, form.photo);
      }
      setForm(null);
    } catch (e: any) {
      showAlert('Could not save', e?.message ?? 'Something went wrong.');
    } finally {
      setSaving(false);
    }
  };

  const removeProduct = (p: ArmoryProduct) => {
    confirmAction(
      'Remove from the Armory',
      `Remove "${p.name}" from issue? Members will no longer see it.`,
      'Remove',
      async () => {
        try { await deleteArmoryProduct(p); }
        catch (e: any) { showAlert('Could not remove', e?.message ?? 'Something went wrong.'); }
      },
    );
  };

  const renderProduct = (p: ArmoryProduct) => (
    <View key={p.id} style={st.catalogCard}>
      <View style={st.catalogArtFrame}>
        <View style={st.catalogArtInner}>
          <ProductPhoto path={p.photoPath} style={st.catalogPhoto} />
        </View>
        <View pointerEvents="none" style={st.frameTopMark}>
          <Text style={st.frameTopMarkText}>54 AT COMMAND</Text>
        </View>
      </View>
      <View style={st.catalogCardInfo}>
        <View style={{ flex: 1 }}>
          <Text style={st.catalogProductName}>{p.name}</Text>
          <Text style={st.catalogProductType}>
            {CATEGORY_DISPLAY[p.category] ?? p.category}
          </Text>
        </View>
        {isAdmin && (
          <View style={st.catalogAdminActions}>
            <TouchableOpacity
              onPress={() => openEdit(p)}
              hitSlop={8}
              accessibilityLabel={`Edit ${p.name}`}
            >
              <Feather name="edit" size={16} color={GOLD} />
            </TouchableOpacity>
            <TouchableOpacity
              onPress={() => removeProduct(p)}
              hitSlop={8}
              accessibilityLabel={`Remove ${p.name}`}
            >
              <Feather name="trash-2" size={16} color="rgba(200,80,60,0.9)" />
            </TouchableOpacity>
          </View>
        )}
      </View>
      {!!p.description && <Text style={st.catalogDescription}>{p.description}</Text>}
      <View style={st.displayOnlyMark}>
        <Feather name="eye" size={12} color="rgba(212,168,83,0.75)" />
        <Text style={st.displayOnlyText}>CATALOG DISPLAY · NO CHECKOUT</Text>
      </View>
    </View>
  );

  // ── Issue Locker: issued records, grouped by kind ──
  // Admins can browse any member's locker; viewUid === null means "my locker".
  const [viewUid, setViewUid] = useState<string | null>(null);
  const viewedUid = isAdmin && viewUid ? viewUid : user?.uid ?? null;
  const [records, setRecords] = useState<IssuedRecord[]>([]);
  useEffect(() => {
    if (!viewedUid) { setRecords([]); return; }
    return listenIssuedRecords(viewedUid, setRecords);
  }, [viewedUid]);

  const recordsByKind = useMemo(() => {
    const map: Record<string, IssuedRecord[]> = {};
    for (const r of records) (map[r.kind] ??= []).push(r);
    return map;
  }, [records]);

  // ── Admin: issue-equipment modal ──
  const [issueOpen, setIssueOpen] = useState(false);
  const [members, setMembers] = useState<MemberLite[]>([]);
  const [targetUid, setTargetUid] = useState<'all' | string>('all');
  const [kind, setKind] = useState<LockerKind>(LOCKER_KINDS[0]);
  const [title, setTitle] = useState('');
  const [notes, setNotes] = useState('');
  const [issuePrice, setIssuePrice] = useState('');
  const [issuing, setIssuing] = useState(false);

  // ── Member search filters (admin pickers) ──
  // Separate queries so the locker viewer picker and the issue-modal
  // recipient picker filter independently. Matches Joker ID or name
  // (both live in `label`), case-insensitive.
  const [lockerQuery, setLockerQuery] = useState('');
  const [recipientQuery, setRecipientQuery] = useState('');
  const matchesQuery = (m: MemberLite, q: string) =>
    m.label.toLowerCase().includes(q.trim().toLowerCase());

  // Load members when the admin opens the issue modal OR views the locker tab
  // (the locker tab hosts the admin member picker).
  const needMembers = issueOpen || (isAdmin && view === 'locker');
  useEffect(() => {
    if (!needMembers || members.length > 0) return;
    getAllMembers().then(all => {
      setMembers(all.map((m: any) => ({
        uid: m.uid,
        label: [m.jokerId, m.name].filter(Boolean).join(' — ') || '——',
      })));
    }).catch(() => {});
  }, [needMembers, members.length]);

  const submitIssue = async () => {
    if (!user || issuing) return;
    const t = title.trim();
    if (!t) { Alert.alert('Missing item', 'Name the item being issued.'); return; }
    // Nothing is free: every issued item carries a required dollar price.
    const rawPrice = issuePrice.trim().replace(/^\$/, '');
    const priceNum = Number(rawPrice);
    if (!rawPrice || !Number.isFinite(priceNum) || priceNum < 0) {
      Alert.alert('Invalid price', 'Enter the price in dollars (e.g. 45 or 45.50).');
      return;
    }
    const price = `$${Number.isInteger(priceNum) ? priceNum : priceNum.toFixed(2)}`;
    const recipients = targetUid === 'all' ? members.map(m => m.uid) : [targetUid];
    if (recipients.length === 0) { Alert.alert('No recipients', 'No members to issue to.'); return; }
    setIssuing(true);
    try {
      const failed = await issueItem(user.uid, recipients, { kind, title: t, notes, price });
      if (failed.length > 0) {
        Alert.alert('Partially issued', `${failed.length} of ${recipients.length} records failed to write.`);
      }
      setIssueOpen(false);
      setTitle(''); setNotes(''); setIssuePrice(''); setTargetUid('all'); setKind(LOCKER_KINDS[0]);
    } catch {
      Alert.alert('Issue failed', 'The record could not be written.');
    } finally {
      setIssuing(false);
    }
  };

  const confirmRemove = (rec: IssuedRecord) => {
    if (!viewedUid) return;
    const whose = viewUid && viewUid !== user?.uid ? "this member's" : 'your';
    Alert.alert('Remove record', `Remove "${rec.title}" from ${whose} locker record?`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Remove', style: 'destructive',
        onPress: () => { deleteIssuedRecord(viewedUid, rec.id).catch(() => {}); },
      },
    ]);
  };

  const tabs: { id: ArmoryView; label: string }[] = [
    { id: 'armory', label: 'THE ARMORY' },
    { id: 'locker', label: 'ISSUE LOCKER' },
  ];

  return (
    <View style={st.root}>
      <Image source={MARBLE} style={StyleSheet.absoluteFill} resizeMode="cover" />

      {/* ── Nav bar ── */}
      <View style={[st.nav, { height: navBottom }]}>
        <View style={st.navRow}>
          <View style={st.navSide}>
            <TouchableOpacity
              onPress={() =>
                view === 'landing'
                  ? (router.canGoBack() ? router.back() : router.replace('/(tabs)/home'))
                  : setView('landing')
              }
              activeOpacity={0.75}
            >
              <Image source={NAV_DAGGER} style={st.dagIcon} resizeMode="contain" />
            </TouchableOpacity>
            <TouchableOpacity onPress={() => router.replace('/(tabs)/home')} activeOpacity={0.75}>
              <Image source={NAV_CARDS} style={st.sqIcon} resizeMode="contain" />
            </TouchableOpacity>
          </View>
          <Text style={st.navTitle} numberOfLines={1}>Uniform</Text>
          <View style={st.navSide}>
            <WhisperNavIcon size={34} />
            <BellNavIcon size={34} />
          </View>
        </View>
      </View>

      <View style={[st.labelRow, { top: navBottom + 8 }]}>
        <Text style={st.screenLabel}>UNIFORM</Text>
      </View>

      {/* ── Folder ── */}
      <View style={[st.folderWrap, { top: navBottom + 42 }]}>
        {view === 'landing' ? (
          <View style={[st.body, st.bodyRounded]}>
            <View style={st.landingFill}>
              {/* Store identity: the 54 Shadows At Command emblem, unaltered */}
              <View style={st.emblemWrap}>
                <Image
                  source={UNIFORM_EMBLEM}
                  style={st.emblem}
                  resizeMode="contain"
                  accessibilityLabel="54 Shadows At Command"
                />
                <BloodDrip width={64} height={30} seed={21} count={3} style={st.emblemDrip} />
              </View>
              <Text style={st.storeName}>54 SHADOWS AT COMMAND</Text>
              {/* Two-tone headline: gold line over cream line */}
              <Text style={st.heroLineGold}>THE SYSTEM</Text>
              <Text style={st.heroLineCream}>CONTINUES HERE</Text>

              <Text style={st.landingSubtitle}>
                Official gear for the 54. Issued, not sold.
              </Text>
              <Text style={st.landingTagline}>Every piece is issued. Every piece has purpose.</Text>

              <TouchableOpacity
                style={st.primaryBtn}
                onPress={() => setView('armory')}
                activeOpacity={0.85}
                accessibilityLabel="Enter the Armory"
              >
                <Text style={st.primaryBtnText}>ENTER THE ARMORY  →</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={st.linkBtn}
                onPress={() => setView('locker')}
                activeOpacity={0.85}
                accessibilityLabel="View Issued Equipment"
              >
                <Text style={st.linkBtnText}>VIEW ISSUED EQUIPMENT  →</Text>
              </TouchableOpacity>
            </View>
            <Text style={st.footerText}>
              Official gear for the 54. Issued, not sold.{'\n'}© The Jester's Hand. Members only.
            </Text>
          </View>
        ) : (
          <>
            <View style={st.tabsRow}>
              {tabs.map(t => {
                const active = t.id === view;
                return (
                  <TouchableOpacity
                    key={t.id}
                    style={[st.tab, active && st.tabActive]}
                    onPress={() => setView(t.id)}
                    activeOpacity={0.8}
                  >
                    <Text style={[st.tabText, active && st.tabTextActive]} numberOfLines={1}>
                      {t.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={st.body}>
              <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 8 }}>
                {view === 'armory' ? (
                  <>
                    <Text style={st.pageTitleGold}>ARMORY INVENTORY</Text>
                    <Text style={st.pageSubtitle}>
                      A visual catalog of issued gear, books, archives, and author art.
                    </Text>

                    <View style={st.pillRow}>
                      {ARMORY_FILTERS.map(c => {
                        const active = catFilter === c;
                        return (
                          <TouchableOpacity
                            key={c}
                            style={[st.pill, active && st.pillActive]}
                            onPress={() => setCatFilter(c)}
                            activeOpacity={0.8}
                            accessibilityRole="button"
                            accessibilityState={{ selected: active }}
                            testID={`armory-filter-${c.toLowerCase().replace(/\s+/g, '-')}`}
                          >
                            <Text style={[st.pillText, active && st.pillTextActive]}>
                              {c}
                            </Text>
                          </TouchableOpacity>
                        );
                      })}
                    </View>

                    {isAdmin && (
                      <TouchableOpacity
                        style={st.stockBtn}
                        onPress={openAdd}
                        activeOpacity={0.85}
                        accessibilityLabel="Stock the Armory"
                        testID="armory-stock-button"
                      >
                        <Feather name="plus" size={14} color={CREAM} />
                        <Text style={st.stockBtnText}>STOCK THE ARMORY</Text>
                      </TouchableOpacity>
                    )}

                    {visibleSections.map(section => (
                      <View key={section.id} style={st.collectionSection}>
                        <View style={st.collectionHeading}>
                          <View style={st.collectionRule} />
                          <View style={st.collectionHeadingCopy}>
                            <Text style={st.collectionTitle}>
                              {`${section.number} - ${section.title}`}
                            </Text>
                          </View>
                          <View style={st.collectionRule} />
                        </View>

                        {section.slots.map(slot => {
                          const items = productsFor(slot.category);
                          return (
                            <View key={slot.category} style={st.collectionGroup}>
                              {section.category === 'Author Art' && (
                                <Text style={st.collectionGroupTitle}>{slot.title.toUpperCase()}</Text>
                              )}
                              {items.length
                                ? items.map(renderProduct)
                                : <ComingSoonCard label={slot.title} icon={slot.icon} />}
                            </View>
                          );
                        })}
                      </View>
                    ))}
                  </>
                ) : (
                  <>
                    <Text style={st.pageTitle}>Issue Locker</Text>
                    <Text style={st.pageSubtitle}>
                      {isAdmin && viewUid
                        ? `Reviewing the locker record of ${members.find(m => m.uid === viewUid)?.label ?? 'this member'}.`
                        : "Your personal record of equipment, rewards, and artifacts issued during your tenure in The Jester's Hand."}
                    </Text>

                    {/* Admin: browse any member's locker */}
                    {isAdmin && (
                      <View style={st.viewerBox}>
                        <Text style={st.fieldLabel}>VIEWING LOCKER</Text>
                        <TextInput
                          style={st.searchInput}
                          value={lockerQuery}
                          onChangeText={setLockerQuery}
                          placeholder="Search by Joker ID or name…"
                          placeholderTextColor="rgba(237,224,196,0.3)"
                          autoCapitalize="none"
                          autoCorrect={false}
                          accessibilityLabel="Search members"
                        />
                        <View style={st.chipWrap}>
                          <TouchableOpacity
                            style={[st.chip, !viewUid && st.chipActive]}
                            onPress={() => setViewUid(null)}
                            activeOpacity={0.8}
                          >
                            <Text style={[st.chipText, !viewUid && st.chipTextActive]}>MY LOCKER</Text>
                          </TouchableOpacity>
                          {members.filter(m => m.uid !== user?.uid && matchesQuery(m, lockerQuery)).map(m => (
                            <TouchableOpacity
                              key={m.uid}
                              style={[st.chip, viewUid === m.uid && st.chipActive]}
                              onPress={() => setViewUid(m.uid)}
                              activeOpacity={0.8}
                            >
                              <Text style={[st.chipText, viewUid === m.uid && st.chipTextActive]} numberOfLines={1}>
                                {m.label}
                              </Text>
                            </TouchableOpacity>
                          ))}
                        </View>
                      </View>
                    )}

                    {isAdmin && (
                      <TouchableOpacity
                        style={st.issueBtn}
                        onPress={() => setIssueOpen(true)}
                        activeOpacity={0.85}
                        accessibilityLabel="Issue equipment to members"
                      >
                        <Feather name="plus" size={14} color={CREAM} />
                        <Text style={st.issueBtnText}>ISSUE EQUIPMENT</Text>
                      </TouchableOpacity>
                    )}

                    {LOCKER_KINDS.map(k => {
                      const items = recordsByKind[k] ?? [];
                      return (
                        <View key={k} style={st.category}>
                          <View style={st.lockerRow}>
                            <Feather name="chevron-right" size={13} color="rgba(212,168,83,0.5)" />
                            <Text style={st.lockerRowText}>{k}</Text>
                          </View>
                          {items.length === 0 ? (
                            <View style={st.emptyRow}>
                              <Text style={st.emptyRowText}>Nothing issued under this record yet.</Text>
                            </View>
                          ) : items.map(rec => (
                            <View key={rec.id} style={st.recordRow}>
                              <View style={{ flex: 1 }}>
                                <Text style={st.recordTitle}>{rec.title}</Text>
                                {!!rec.notes && <Text style={st.recordNotes}>{rec.notes}</Text>}
                                {!!rec.price && <Text style={st.recordPrice}>{rec.price} owed</Text>}
                                <Text style={st.recordDate}>
                                  {formatIssuedTimestamp(rec.createdAt) || 'Issued'}
                                </Text>
                              </View>
                              {isAdmin && (
                                <TouchableOpacity
                                  onPress={() => confirmRemove(rec)}
                                  activeOpacity={0.7}
                                  accessibilityLabel={`Remove ${rec.title}`}
                                  hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                                >
                                  <Feather name="trash-2" size={14} color="rgba(212,168,83,0.55)" />
                                </TouchableOpacity>
                              )}
                            </View>
                          ))}
                        </View>
                      );
                    })}

                    {records.length === 0 && (
                      <View style={st.lockerEmpty}>
                        <Feather name="save" size={26} color="rgba(212,168,83,0.3)" />
                        <Text style={st.lockerEmptyText}>Nothing additional has been issued yet.</Text>
                      </View>
                    )}
                  </>
                )}
                <Text style={st.footerText}>
                  Official gear for the 54. Issued, not sold.{'\n'}© The Jester's Hand. Members only.
                </Text>
              </ScrollView>

            </View>
          </>
        )}
      </View>

      {/* ── Admin: issue-equipment modal ── */}
      <Modal visible={issueOpen} transparent animationType="fade" onRequestClose={() => setIssueOpen(false)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={st.modalBackdrop}
        >
          <View style={st.modalCard}>
            <Text style={st.modalTitle}>ISSUE EQUIPMENT</Text>
            <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
              <Text style={st.fieldLabel}>RECIPIENT</Text>
              <TextInput
                style={st.searchInput}
                value={recipientQuery}
                onChangeText={setRecipientQuery}
                placeholder="Search by Joker ID or name…"
                placeholderTextColor="rgba(237,224,196,0.3)"
                autoCapitalize="none"
                autoCorrect={false}
                accessibilityLabel="Search recipients"
              />
              <View style={st.chipWrap}>
                <TouchableOpacity
                  style={[st.chip, targetUid === 'all' && st.chipActive]}
                  onPress={() => setTargetUid('all')}
                  activeOpacity={0.8}
                >
                  <Text style={[st.chipText, targetUid === 'all' && st.chipTextActive]}>ALL MEMBERS</Text>
                </TouchableOpacity>
                {members.filter(m => matchesQuery(m, recipientQuery)).map(m => (
                  <TouchableOpacity
                    key={m.uid}
                    style={[st.chip, targetUid === m.uid && st.chipActive]}
                    onPress={() => setTargetUid(m.uid)}
                    activeOpacity={0.8}
                  >
                    <Text style={[st.chipText, targetUid === m.uid && st.chipTextActive]} numberOfLines={1}>
                      {m.label}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={st.fieldLabel}>RECORD</Text>
              <View style={st.chipWrap}>
                {LOCKER_KINDS.map(k => (
                  <TouchableOpacity
                    key={k}
                    style={[st.chip, kind === k && st.chipActive]}
                    onPress={() => setKind(k)}
                    activeOpacity={0.8}
                  >
                    <Text style={[st.chipText, kind === k && st.chipTextActive]} numberOfLines={1}>{k}</Text>
                  </TouchableOpacity>
                ))}
              </View>

              <Text style={st.fieldLabel}>ITEM</Text>
              <TextInput
                style={st.input}
                value={title}
                onChangeText={setTitle}
                placeholder="What is being issued"
                placeholderTextColor="rgba(237,224,196,0.3)"
                maxLength={200}
              />

              <Text style={st.fieldLabel}>PRICE</Text>
              <TextInput
                style={st.input}
                value={issuePrice}
                onChangeText={setIssuePrice}
                placeholder="e.g. 45 or 45.50"
                placeholderTextColor="rgba(237,224,196,0.3)"
                keyboardType="decimal-pad"
                maxLength={12}
                accessibilityLabel="Price in dollars"
              />

              <Text style={st.fieldLabel}>DETAILS (OPTIONAL)</Text>
              <TextInput
                style={[st.input, st.inputMulti]}
                value={notes}
                onChangeText={setNotes}
                placeholder="Size, edition, occasion…"
                placeholderTextColor="rgba(237,224,196,0.3)"
                maxLength={2000}
                multiline
              />

              <TouchableOpacity
                style={[st.primaryBtn, { marginTop: 14 }, issuing && { opacity: 0.6 }]}
                onPress={submitIssue}
                disabled={issuing}
                activeOpacity={0.85}
              >
                {issuing
                  ? <ActivityIndicator color={CREAM} />
                  : <Text style={st.primaryBtnText}>ISSUE</Text>}
              </TouchableOpacity>
              <TouchableOpacity
                style={st.modalCancel}
                onPress={() => setIssueOpen(false)}
                activeOpacity={0.75}
              >
                <Text style={st.modalCancelText}>CANCEL</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </KeyboardAvoidingView>
      </Modal>

      {/* ── Admin: add / edit product sheet ── */}
      <Modal visible={!!form && isAdmin} animationType="slide" transparent onRequestClose={() => setForm(null)}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={st.sheetBackdrop}
        >
          <View style={st.sheet}>
            <View style={st.sheetHead}>
              <Text style={st.sheetTitle}>
                {form?.productId ? 'EDIT EQUIPMENT' : 'STOCK THE ARMORY'}
              </Text>
              <TouchableOpacity onPress={() => setForm(null)} hitSlop={8} accessibilityLabel="Close">
                <Feather name="x" size={20} color="rgba(237,224,196,0.7)" />
              </TouchableOpacity>
            </View>

            {form && (
              <ScrollView showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
                <Text style={st.fieldLabel}>NAME</Text>
                <TextInput
                  style={st.input}
                  value={form.name}
                  onChangeText={t => setForm({ ...form, name: t })}
                  placeholder="e.g. Jester's Field Jacket"
                  placeholderTextColor="rgba(237,224,196,0.3)"
                  maxLength={200}
                />

                <Text style={st.fieldLabel}>CATEGORY</Text>
                <View style={st.chipWrap}>
                  {ARMORY_CATEGORIES.map(c => {
                    const active = form.category === c;
                    return (
                      <TouchableOpacity
                        key={c}
                        style={[st.chip, active && st.chipActive]}
                        onPress={() => setForm({ ...form, category: c })}
                        activeOpacity={0.8}
                      >
                        <Text style={[st.chipText, active && st.chipTextActive]}>
                          {c}
                        </Text>
                      </TouchableOpacity>
                    );
                  })}
                </View>

                <Text style={st.fieldLabel}>DESCRIPTION (OPTIONAL)</Text>
                <TextInput
                  style={[st.input, st.inputMulti]}
                  value={form.description}
                  onChangeText={t => setForm({ ...form, description: t })}
                  placeholder="Details members should know…"
                  placeholderTextColor="rgba(237,224,196,0.3)"
                  multiline
                  maxLength={2000}
                />

                <Text style={st.fieldLabel}>IMAGE REQUIRED</Text>
                <TouchableOpacity
                  style={st.photoBtn}
                  onPress={pickPhoto}
                  activeOpacity={0.85}
                  accessibilityLabel="Choose Armory item image"
                  testID="armory-photo-picker"
                >
                  {form.photo ? (
                    <Image source={{ uri: form.photo.uri }} style={st.photoPreview} resizeMode="cover" />
                  ) : form.existingPhotoPath ? (
                    <ProductPhoto path={form.existingPhotoPath} style={st.photoPreview} />
                  ) : (
                    <View style={st.photoBtnEmpty}>
                      <Feather name="camera" size={18} color={CREAM} />
                      <Text style={st.photoBtnText}>Choose a photo</Text>
                    </View>
                  )}
                </TouchableOpacity>
                <Text style={st.photoHint}>Choose an image, enter a name, then select its category.</Text>

                <TouchableOpacity
                  style={[st.primaryBtn, { marginTop: 16, opacity: saving ? 0.6 : 1 }]}
                  onPress={saveForm}
                  disabled={saving}
                  activeOpacity={0.85}
                  accessibilityLabel={form.productId ? 'Save changes' : 'Add to the Armory'}
                >
                  {saving ? (
                    <ActivityIndicator size="small" color={CREAM} />
                  ) : (
                    <Text style={st.primaryBtnText}>
                      {form.productId ? 'SAVE CHANGES' : 'ADD TO THE ARMORY'}
                    </Text>
                  )}
                </TouchableOpacity>
                <View style={{ height: 24 }} />
              </ScrollView>
            )}
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
}

const st = StyleSheet.create({
  root: { flex: 1, backgroundColor: '#000' },

  nav:      { position: 'absolute', top: 0, left: 0, right: 0, backgroundColor: '#000', zIndex: 20, justifyContent: 'flex-end' },
  navRow:   { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10, paddingBottom: 8 },
  navTitle: { flex: 1, textAlign: 'center', color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 15, letterSpacing: 2 },
  navSide:  { flexDirection: 'row', alignItems: 'center', gap: 2 },
  dagIcon:  { width: 48, height: 26 },
  sqIcon:   { width: 34, height: 34 },

  labelRow: {
    position: 'absolute', left: 0, right: 0, zIndex: 10,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
  },
  screenLabel: {
    ...MARBLE_TEXT_SHADOW,
    textAlign: 'center', color: GOLD, fontFamily: 'Cinzel_700Bold',
    fontSize: 18, letterSpacing: 3,
  },

  folderWrap: { position: 'absolute', left: SIDE, right: SIDE, bottom: SIDE },

  tabsRow: { flexDirection: 'row', gap: 6 },
  tab: {
    flex: 1, height: TAB_H,
    backgroundColor: '#080808',
    borderTopLeftRadius: 10, borderTopRightRadius: 10,
    borderWidth: 1, borderBottomWidth: 0,
    borderColor: 'rgba(200,165,60,0.18)',
    justifyContent: 'center', alignItems: 'center', paddingHorizontal: 4,
  },
  tabActive: { backgroundColor: BUTTON_ACCENT_SOFT, borderColor: BUTTON_ACCENT },
  tabText: {
    color: 'rgba(237,224,196,0.35)', fontFamily: 'Cinzel_600SemiBold',
    fontSize: 11, letterSpacing: 1.2,
  },
  tabTextActive: { color: CREAM },

  body: {
    flex: 1,
    backgroundColor: '#0A0A0A',
    borderBottomLeftRadius: 10, borderBottomRightRadius: 10,
    borderWidth: 1, borderColor: 'rgba(200,165,60,0.22)',
    padding: SIDE,
  },
  bodyRounded: { borderRadius: 10 },

  // Landing / hero
  landingFill: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, paddingHorizontal: 8 },
  emblemWrap: { width: 132, height: 158, alignItems: 'center', marginBottom: 2 },
  emblem: { width: 132, height: 158 },
  emblemDrip: { position: 'absolute', bottom: -6, left: 34 },
  storeName: {
    color: 'rgba(212,168,83,0.85)', fontFamily: 'Cinzel_600SemiBold', fontSize: 10.5,
    letterSpacing: 3, textAlign: 'center', marginBottom: 4,
  },
  heroLineGold: {
    color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 22, letterSpacing: 5, textAlign: 'center',
  },
  heroLineCream: {
    color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 22, letterSpacing: 5,
    textAlign: 'center', marginTop: -4,
  },
  landingSubtitle: {
    color: 'rgba(237,224,196,0.75)', fontFamily: 'Inter_400Regular', fontSize: 12.5,
    textAlign: 'center', lineHeight: 20,
  },
  landingTagline: {
    color: 'rgba(237,224,196,0.45)', fontFamily: 'Inter_500Medium', fontSize: 10.5, letterSpacing: 1.5,
    textAlign: 'center', marginBottom: 14, textTransform: 'uppercase',
  },
  primaryBtn: {
    alignSelf: 'stretch', borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT,
    paddingVertical: 13, alignItems: 'center',
  },
  primaryBtnText: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 12, letterSpacing: 2 },
  secondaryBtn: {
    alignSelf: 'stretch', borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, paddingVertical: 13, alignItems: 'center',
  },
  secondaryBtnText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 12, letterSpacing: 2 },
  linkBtn: {
    alignSelf: 'stretch', borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT,
    paddingVertical: 13, alignItems: 'center',
  },
  linkBtnText: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 11.5, letterSpacing: 2 },

  // Armory
  pageTitle: {
    color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 19, letterSpacing: 2.5,
    textAlign: 'center', marginTop: 4,
  },
  pageTitleGold: {
    color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 19, letterSpacing: 3,
    textAlign: 'center', marginTop: 4,
  },
  pillRow: {
    flexDirection: 'row', flexWrap: 'wrap', gap: 7, justifyContent: 'center',
    marginBottom: 16,
  },
  pill: {
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    paddingHorizontal: 12, paddingVertical: 7,
  },
  pillActive: { backgroundColor: BUTTON_ACCENT_SOFT, borderColor: BUTTON_ACCENT },
  pillText: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.5 },
  pillTextActive: { color: CREAM },
  collectionSection: {
    marginTop: 12, marginBottom: 14, padding: 10,
    backgroundColor: 'rgba(4,3,1,0.92)',
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.4)',
  },
  collectionHeading: { flexDirection: 'row', alignItems: 'center', gap: 9, marginBottom: 4 },
  collectionRule: { height: 1, flex: 1, backgroundColor: 'rgba(212,168,83,0.5)' },
  collectionHeadingCopy: { flexDirection: 'row', alignItems: 'center', gap: 7 },
  collectionNumber: {
    color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 9, letterSpacing: 1.4,
  },
  collectionTitle: {
    color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 12, letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  collectionGroup: { marginTop: 9 },
  collectionGroupTitle: {
    color: 'rgba(212,168,83,0.78)', fontFamily: 'Cinzel_700Bold',
    fontSize: 10, letterSpacing: 1.8, marginTop: 5, marginBottom: 3,
  },
  catalogCard: {
    marginTop: 11, padding: 10,
    backgroundColor: '#080704',
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.62)',
  },
  catalogArtFrame: {
    width: '100%', padding: 5, borderWidth: 1,
    borderColor: 'rgba(237,224,196,0.4)', backgroundColor: '#050403',
  },
  catalogArtInner: {
    width: '100%', borderWidth: 2, borderColor: 'rgba(212,168,83,0.82)',
    overflow: 'hidden', backgroundColor: '#100d07',
  },
  catalogPhoto: { width: '100%', height: 245, backgroundColor: '#100d07' },
  frameTopMark: {
    position: 'absolute', top: 10, left: 10, right: 10,
    alignItems: 'center', paddingVertical: 4,
    backgroundColor: 'rgba(0,0,0,0.78)',
  },
  frameTopMarkText: {
    color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 8, letterSpacing: 2.5,
  },
  catalogCardInfo: {
    flexDirection: 'row', alignItems: 'center', gap: 12, paddingTop: 10,
  },
  catalogProductName: {
    color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 14, letterSpacing: 0.8,
  },
  catalogProductType: {
    color: 'rgba(212,168,83,0.82)', fontFamily: 'Inter_600SemiBold',
    fontSize: 9, letterSpacing: 1.7, textTransform: 'uppercase', marginTop: 4,
  },
  catalogAdminActions: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingHorizontal: 5 },
  catalogDescription: {
    color: 'rgba(237,224,196,0.68)', fontFamily: 'Inter_400Regular',
    fontSize: 11, lineHeight: 16, marginTop: 8,
  },
  displayOnlyMark: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7,
    borderTopWidth: 1, borderTopColor: 'rgba(212,168,83,0.25)',
    marginTop: 10, paddingTop: 8,
  },
  displayOnlyText: {
    color: 'rgba(212,168,83,0.78)', fontFamily: 'Inter_600SemiBold',
    fontSize: 8, letterSpacing: 1.7,
  },
  comingCard: {
    marginTop: 11, padding: 8, backgroundColor: '#070604',
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.58)',
  },
  comingFrameOuter: {
    padding: 5, borderWidth: 1, borderColor: 'rgba(237,224,196,0.44)',
    backgroundColor: '#080705',
  },
  comingArtwork: {
    height: 218, alignItems: 'center', justifyContent: 'center',
    overflow: 'hidden', borderWidth: 2, borderColor: 'rgba(212,168,83,0.84)',
    backgroundColor: '#100d07',
  },
  comingArtworkTexture: { opacity: 0.22 },
  comingCornerTop: {
    position: 'absolute', top: 12, left: 14, right: 14,
    flexDirection: 'row', alignItems: 'center', gap: 8,
  },
  comingCornerCode: {
    color: 'rgba(212,168,83,0.92)', fontFamily: 'Cinzel_700Bold',
    fontSize: 9, letterSpacing: 2,
  },
  comingCornerRule: { flex: 1, height: 1, backgroundColor: 'rgba(212,168,83,0.55)' },
  comingMedallion: {
    width: 88, height: 88, alignItems: 'center', justifyContent: 'center',
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.75)',
    backgroundColor: 'rgba(0,0,0,0.63)',
  },
  comingLabel: {
    color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 12,
    letterSpacing: 2.4, marginTop: 12,
  },
  comingBottomRule: { width: '42%', height: 1, backgroundColor: 'rgba(212,168,83,0.62)', marginTop: 9 },
  comingSoon: {
    color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 8,
    letterSpacing: 2.3, marginTop: 7,
  },
  comingCardFooter: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingTop: 9, paddingHorizontal: 2,
  },
  comingFooterTitle: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 12, letterSpacing: 0.8 },
  comingFooterMeta: {
    color: 'rgba(212,168,83,0.65)', fontFamily: 'Inter_600SemiBold',
    fontSize: 8, letterSpacing: 1.5,
  },
  armoryEmpty: { alignItems: 'center', paddingVertical: 56, paddingHorizontal: 16 },
  armoryEmptyText: {
    color: 'rgba(237,224,196,0.45)', fontFamily: 'Inter_500Medium', fontSize: 11.5,
    letterSpacing: 2, textAlign: 'center', lineHeight: 20,
  },

  // Product folder cards
  folderCardWrap: { marginTop: 12 },
  folderCardTab: {
    alignSelf: 'flex-start', marginLeft: 10,
    backgroundColor: '#0D0D0D',
    borderTopLeftRadius: 8, borderTopRightRadius: 8,
    borderWidth: 1, borderBottomWidth: 0, borderColor: 'rgba(212,168,83,0.5)',
    paddingHorizontal: 12, paddingVertical: 5, maxWidth: '70%',
  },
  folderCardTabText: { color: BUTTON_ACCENT, fontFamily: 'Cinzel_700Bold', fontSize: 8.5, letterSpacing: 2 },
  folderCard: {
    backgroundColor: '#0A0A0A',
    borderRadius: 8, borderTopLeftRadius: 0,
    borderWidth: 1, borderColor: 'rgba(212,168,83,0.5)',
    paddingHorizontal: 12, paddingVertical: 11,
  },
  folderCardOpen: { backgroundColor: '#0D0B07' },
  folderCardHead: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  folderCardHeadRight: { flexDirection: 'row', alignItems: 'center', gap: 8, marginLeft: 'auto' },
  folderCardBody: { marginTop: 12, gap: 10 },
  productPhotoLarge: { width: '100%', height: 190, borderRadius: 6, backgroundColor: '#111' },
  folderCardFoot: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: 'rgba(212,168,83,0.18)', paddingTop: 10,
  },
  productPriceLarge: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  issuedTag: {
    color: 'rgba(237,224,196,0.45)', fontFamily: 'Inter_500Medium', fontSize: 9, letterSpacing: 2,
  },
  priceMismatchNote: {
    color: 'rgba(200,80,60,0.85)', fontFamily: 'Inter_500Medium', fontSize: 10.5,
    lineHeight: 15, marginTop: 8,
  },
  buyBox: {
    marginTop: 12, borderTopWidth: 1, borderTopColor: 'rgba(212,168,83,0.18)', paddingTop: 12,
  },
  buyLabel: {
    color: 'rgba(212,168,83,0.75)', fontFamily: 'Inter_600SemiBold', fontSize: 9.5,
    letterSpacing: 2, marginBottom: 8,
  },
  variantRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  variantChip: {
    borderWidth: 1, borderColor: BUTTON_ACCENT, borderRadius: 6,
    paddingVertical: 6, paddingHorizontal: 12, backgroundColor: 'rgba(0,0,0,0.35)',
  },
  variantChipActive: { backgroundColor: BUTTON_ACCENT_SOFT, borderColor: BUTTON_ACCENT },
  variantChipText: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 10, letterSpacing: 1.5 },
  variantChipTextActive: { color: CREAM },
  buyBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, paddingVertical: 11,
  },
  buyBtnText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 12, letterSpacing: 2 },
  cartAddBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, paddingVertical: 10, marginTop: 8,
  },
  cartAddBtnText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 11, letterSpacing: 2 },
  cartBar: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT,
    paddingVertical: 10, paddingHorizontal: 12, marginBottom: 14,
  },
  cartBarText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 11, letterSpacing: 1.6, flex: 1 },
  cartBarTotal: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 12 },
  cartFab: {
    position: 'absolute', right: 14, bottom: 18,
    width: 52, height: 52, borderRadius: 26,
    borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 6, shadowOffset: { width: 0, height: 3 },
    elevation: 6,
  },
  cartFabBadge: {
    position: 'absolute', top: -4, right: -4,
    minWidth: 20, height: 20, borderRadius: 10, paddingHorizontal: 4,
    backgroundColor: '#0B0906', borderWidth: 1, borderColor: BUTTON_ACCENT,
    alignItems: 'center', justifyContent: 'center',
  },
  cartFabBadgeText: { color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 10 },
  cartEmptyText: {
    color: 'rgba(237,224,196,0.5)', fontFamily: 'Inter_400Regular', fontSize: 11.5,
    textAlign: 'center', paddingVertical: 18,
  },
  cartLine: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginTop: 10, paddingVertical: 8, paddingHorizontal: 10,
    borderRadius: 8, borderWidth: 1, borderColor: 'rgba(212,168,83,0.25)',
    backgroundColor: 'rgba(212,168,83,0.05)',
  },
  cartLineName: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 11.5, letterSpacing: 0.6 },
  cartLineVariant: { color: 'rgba(212,168,83,0.75)', fontFamily: 'Inter_600SemiBold', fontSize: 9, letterSpacing: 1.5, marginTop: 2 },
  cartLinePrice: { color: GOLD, fontFamily: 'Inter_500Medium', fontSize: 10.5, marginTop: 2 },
  cartPriceUpdated: { color: 'rgba(200,140,60,0.95)', fontFamily: 'Inter_600SemiBold', fontSize: 8.5, letterSpacing: 1.2, marginTop: 3 },
  cartQtyBox: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  cartQtyBtn: {
    width: 24, height: 24, borderRadius: 6, borderWidth: 1,
    borderColor: BUTTON_ACCENT, backgroundColor: BUTTON_ACCENT_SOFT,
    alignItems: 'center', justifyContent: 'center',
  },
  cartQtyText: {
    color: CREAM, fontFamily: 'Inter_600SemiBold', fontSize: 12, minWidth: 16, textAlign: 'center',
  },
  cartTotalRow: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    borderTopWidth: 1, borderTopColor: 'rgba(212,168,83,0.18)',
    marginTop: 12, paddingTop: 10, paddingHorizontal: 2,
  },
  cartTotalLabel: { color: 'rgba(237,224,196,0.6)', fontFamily: 'Cinzel_600SemiBold', fontSize: 11, letterSpacing: 2 },
  cartTotalValue: { color: GOLD, fontFamily: 'Inter_600SemiBold', fontSize: 14 },
  buyHint: {
    color: 'rgba(237,224,196,0.4)', fontFamily: 'Inter_500Medium', fontSize: 9,
    letterSpacing: 0.5, textAlign: 'center', marginTop: 8,
  },
  adminIconBtn: { flexDirection: 'row', alignItems: 'center', gap: 5 },
  adminIconText: { color: 'rgba(212,168,83,0.8)', fontFamily: 'Inter_600SemiBold', fontSize: 9.5, letterSpacing: 1.5 },
  pageSubtitle: {
    color: 'rgba(237,224,196,0.6)', fontFamily: 'Cinzel_600SemiBold', fontSize: 11,
    textAlign: 'center', lineHeight: 17, marginTop: 6, marginBottom: 14, paddingHorizontal: 6,
  },
  stockBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, paddingVertical: 10, marginBottom: 14,
  },
  stockBtnText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 11, letterSpacing: 1.6 },
  featured: {
    borderRadius: 10, borderWidth: 1, borderColor: 'rgba(212,168,83,0.45)',
    backgroundColor: 'rgba(212,168,83,0.06)', padding: 12, marginBottom: 14,
  },
  featuredTitle: {
    color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 13, letterSpacing: 2, textAlign: 'center',
  },
  featuredSub: {
    color: 'rgba(237,224,196,0.6)', fontFamily: 'Inter_400Regular', fontSize: 10.5,
    lineHeight: 15, textAlign: 'center', marginTop: 5,
  },
  authorArt: {
    borderRadius: 10, borderWidth: 1, borderColor: 'rgba(212,168,83,0.45)',
    backgroundColor: 'rgba(5,3,0,0.88)', padding: 12, marginBottom: 14,
  },
  authorArtHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8 },
  authorArtTitle: { color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 13, letterSpacing: 2 },
  authorArtIntro: {
    color: 'rgba(237,224,196,0.6)', fontFamily: 'Inter_400Regular', fontSize: 10.5,
    lineHeight: 15, textAlign: 'center', marginTop: 5,
  },
  authorArtGroup: {
    marginTop: 12, paddingTop: 10, borderTopWidth: 1, borderTopColor: 'rgba(212,168,83,0.18)',
  },
  authorArtGroupTitle: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 10.5, letterSpacing: 1.8 },
  authorArtPlaceholder: {
    marginTop: 7, paddingVertical: 9, paddingHorizontal: 10,
    borderRadius: 7, borderWidth: 1, borderColor: 'rgba(200,165,60,0.14)',
    backgroundColor: 'rgba(10,8,4,0.7)',
  },
  authorArtPlaceholderTitle: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 10.5, letterSpacing: 0.5 },
  authorArtPlaceholderNote: {
    color: 'rgba(237,224,196,0.45)', fontFamily: 'Inter_400Regular', fontSize: 9.5, marginTop: 3,
  },
  category: {
    borderRadius: 10, borderWidth: 1, borderColor: 'rgba(200,165,60,0.18)',
    backgroundColor: 'rgba(5,3,0,0.82)', padding: 12, marginBottom: 10,
  },
  categoryHead: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  categoryLabel: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 11.5, letterSpacing: 2 },
  emptyRow: { flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 9 },
  emptyRowText: {
    color: 'rgba(237,224,196,0.4)', fontFamily: 'Inter_400Regular', fontSize: 10.5, flex: 1,
  },

  // Product rows
  productRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 10,
    borderRadius: 8, borderWidth: 1, borderColor: 'rgba(200,165,60,0.14)',
    backgroundColor: 'rgba(10,8,4,0.7)', padding: 8,
  },
  productPhoto: { width: 54, height: 54, borderRadius: 6, backgroundColor: '#111' },
  photoFallback: { alignItems: 'center', justifyContent: 'center' },
  productInfo: { flex: 1, gap: 2 },
  productName: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 12, letterSpacing: 0.6 },
  productDesc: { color: 'rgba(237,224,196,0.55)', fontFamily: 'Inter_400Regular', fontSize: 10, lineHeight: 14 },
  productPrice: { color: GOLD, fontFamily: 'Inter_500Medium', fontSize: 11, marginTop: 1 },
  productAdmin: { flexDirection: 'row', alignItems: 'center', gap: 18, paddingTop: 2 },

  // Locker
  lockerRow: { flexDirection: 'row', alignItems: 'center', gap: 7, paddingVertical: 6 },
  lockerRowText: { color: 'rgba(237,224,196,0.75)', fontFamily: 'Cinzel_600SemiBold', fontSize: 11, letterSpacing: 0.8 },
  lockerEmpty: { alignItems: 'center', gap: 10, paddingVertical: 22 },
  lockerEmptyText: {
    color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 12, opacity: 0.5, textAlign: 'center',
  },

  // Issued records
  recordRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10,
    marginTop: 8, marginLeft: 20, paddingVertical: 6, paddingHorizontal: 10,
    borderRadius: 8, borderWidth: 1, borderColor: 'rgba(212,168,83,0.25)',
    backgroundColor: 'rgba(212,168,83,0.05)',
  },
  recordTitle: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 11.5, letterSpacing: 0.6 },
  recordNotes: { color: 'rgba(237,224,196,0.55)', fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 2 },
  recordPrice: { color: GOLD, fontFamily: 'Inter_500Medium', fontSize: 10, marginTop: 2 },
  recordDate:  { color: 'rgba(212,168,83,0.6)', fontFamily: 'Inter_400Regular', fontSize: 9, marginTop: 3 },

  viewerBox: { marginBottom: 12 },
  issueBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    alignSelf: 'stretch', borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT,
    paddingVertical: 10, marginBottom: 12,
  },
  issueBtnText: { color: CREAM, fontFamily: 'Cinzel_700Bold', fontSize: 11, letterSpacing: 2 },

  // Issue modal
  modalBackdrop: {
    flex: 1, backgroundColor: 'rgba(0,0,0,0.82)',
    justifyContent: 'center', padding: SIDE,
  },
  modalCard: {
    maxHeight: '86%', borderRadius: 12, borderWidth: 1,
    borderColor: 'rgba(212,168,83,0.4)', backgroundColor: '#0C0A06', padding: 16,
  },
  modalTitle: {
    color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 14, letterSpacing: 2.5,
    textAlign: 'center', marginBottom: 10,
  },
  fieldLabel: {
    color: 'rgba(237,224,196,0.55)', fontFamily: 'Cinzel_600SemiBold',
    fontSize: 10, letterSpacing: 1.5, marginTop: 12, marginBottom: 6,
  },
  chipWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  searchInput: {
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: 'rgba(5,3,0,0.6)', color: CREAM,
    fontFamily: 'Inter_400Regular', fontSize: 11,
    paddingHorizontal: 10, paddingVertical: 8, marginBottom: 8,
  },
  chip: {
    borderRadius: 14, borderWidth: 1, borderColor: BUTTON_ACCENT,
    paddingHorizontal: 10, paddingVertical: 6, maxWidth: '100%',
  },
  chipActive: { backgroundColor: BUTTON_ACCENT_SOFT, borderColor: BUTTON_ACCENT },
  chipText: { color: CREAM, fontFamily: 'Inter_500Medium', fontSize: 10.5 },
  chipTextActive: { color: CREAM },
  input: {
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: 'rgba(255,255,255,0.03)', color: CREAM,
    paddingHorizontal: 10, paddingVertical: 9,
    fontFamily: 'Inter_400Regular', fontSize: 12,
  },
  inputMulti: { minHeight: 64, textAlignVertical: 'top' },
  modalCancel: { alignItems: 'center', paddingVertical: 12 },
  modalCancelText: {
    color: 'rgba(237,224,196,0.5)', fontFamily: 'Cinzel_600SemiBold',
    fontSize: 11, letterSpacing: 2,
  },

  footerText: {
    color: 'rgba(237,224,196,0.35)', fontFamily: 'Inter_400Regular', fontSize: 9.5,
    textAlign: 'center', letterSpacing: 0.5, marginTop: 12,
  },

  // Product sheet
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.72)', justifyContent: 'flex-end' },
  sheet: {
    maxHeight: '88%',
    backgroundColor: '#0C0A06',
    borderTopLeftRadius: 14, borderTopRightRadius: 14,
    borderWidth: 1, borderColor: 'rgba(200,165,60,0.3)',
    padding: SIDE, paddingBottom: 28,
  },
  sheetHead: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    marginBottom: 10,
  },
  sheetTitle: { color: GOLD, fontFamily: 'Cinzel_700Bold', fontSize: 14, letterSpacing: 2 },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 14,
    borderRadius: 8, borderWidth: 1, borderColor: 'rgba(200,165,60,0.18)',
    padding: 10, backgroundColor: 'rgba(212,168,83,0.04)',
  },
  switchLabel: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 11, letterSpacing: 1.2 },
  switchHint: { color: 'rgba(237,224,196,0.5)', fontFamily: 'Inter_400Regular', fontSize: 10, marginTop: 2 },
  photoBtn: {
    borderRadius: 8, borderWidth: 1, borderColor: BUTTON_ACCENT,
    backgroundColor: BUTTON_ACCENT_SOFT, overflow: 'hidden',
  },
  photoBtnEmpty: { alignItems: 'center', justifyContent: 'center', gap: 6, paddingVertical: 22 },
  photoBtnText: { color: CREAM, fontFamily: 'Cinzel_600SemiBold', fontSize: 11, letterSpacing: 1 },
  photoPreview: { width: '100%', height: 150 },
  photoHint: {
    color: 'rgba(237,224,196,0.4)', fontFamily: 'Inter_400Regular', fontSize: 9.5, marginTop: 5,
  },
});
