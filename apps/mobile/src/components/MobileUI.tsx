import React from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { MOBILE_COLORS, MOBILE_METRICS } from '../theme/tokens.ts';

export function ScreenHeader({
  title,
  subtitle,
  isOnline,
  unreadCount = 0,
  onSyncPress,
  onNotificationsPress,
  onLogoutPress,
}: {
  title: string;
  subtitle?: string | null;
  isOnline: boolean;
  unreadCount?: number;
  onSyncPress?: () => void;
  onNotificationsPress?: () => void;
  onLogoutPress?: () => void;
}) {
  return (
    <View style={styles.headerContainer}>
      <View style={styles.headerTextWrap}>
        <Text style={styles.headerTitle} numberOfLines={1}>
          {title}
        </Text>
        <View style={styles.headerSubRow}>
          <View
            style={[
              styles.connectionTag,
              { backgroundColor: isOnline ? MOBILE_COLORS.successBg : MOBILE_COLORS.errorBg },
            ]}
          >
            <Text
              style={[
                styles.connectionTagText,
                { color: isOnline ? MOBILE_COLORS.successText : MOBILE_COLORS.errorText },
              ]}
            >
              {isOnline ? 'Sincronizado' : 'Sem conexão'}
            </Text>
          </View>
          {subtitle ? (
            <Text style={styles.headerSubtitle} numberOfLines={1}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      </View>

      <View style={styles.headerActions}>
        {onSyncPress ? (
          <TouchableOpacity
            onPress={onSyncPress}
            accessibilityLabel="Atualizar dados"
            style={styles.iconActionBtn}
          >
            <Ionicons name="refresh-outline" size={20} color={MOBILE_COLORS.primary} />
          </TouchableOpacity>
        ) : null}
        {onNotificationsPress ? (
          <TouchableOpacity
            onPress={onNotificationsPress}
            accessibilityLabel="Notificações"
            style={styles.iconActionBtn}
          >
            <Ionicons name="notifications-outline" size={20} color={MOBILE_COLORS.primary} />
            {unreadCount > 0 ? (
              <View style={styles.badgeCircle}>
                <Text style={styles.badgeCircleText}>{unreadCount > 9 ? '9+' : unreadCount}</Text>
              </View>
            ) : null}
          </TouchableOpacity>
        ) : null}
        {onLogoutPress ? (
          <TouchableOpacity
            onPress={onLogoutPress}
            accessibilityLabel="Sair"
            style={styles.iconActionBtn}
          >
            <Ionicons name="log-out-outline" size={20} color={MOBILE_COLORS.errorText} />
          </TouchableOpacity>
        ) : null}
      </View>
    </View>
  );
}

export interface BottomTabItem<T extends string> {
  key: T;
  label: string;
  icon: string;
  badge?: number;
}

export function BottomTabBar<T extends string>({
  items,
  activeKey,
  onSelect,
}: {
  items: BottomTabItem<T>[];
  activeKey: T;
  onSelect: (key: T) => void;
}) {
  return (
    <View style={styles.tabBar}>
      {items.map((item) => {
        const active = item.key === activeKey;
        return (
          <TouchableOpacity
            key={item.key}
            onPress={() => onSelect(item.key)}
            style={styles.tabItem}
            activeOpacity={0.75}
          >
            <View style={styles.tabIconWrap}>
              <Ionicons
                name={item.icon}
                size={21}
                color={active ? MOBILE_COLORS.primary : MOBILE_COLORS.textSecondary}
              />
              {item.badge && item.badge > 0 ? (
                <View style={styles.tabBadge}>
                  <Text style={styles.tabBadgeText}>{item.badge > 9 ? '9+' : item.badge}</Text>
                </View>
              ) : null}
            </View>
            <Text
              style={[
                styles.tabLabel,
                { color: active ? MOBILE_COLORS.primary : MOBILE_COLORS.textSecondary },
                active ? styles.tabLabelActive : null,
              ]}
              numberOfLines={1}
            >
              {item.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function Card({
  children,
  style,
}: {
  children: React.ReactNode;
  style?: Record<string, unknown>;
}) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function StatTile({
  label,
  value,
  tone = 'teal',
}: {
  label: string;
  value: string | number;
  tone?: 'teal' | 'coral' | 'sage' | 'neutral';
}) {
  const bgMap = {
    teal: MOBILE_COLORS.successBg,
    coral: MOBILE_COLORS.coralSoft,
    sage: '#EEF5F2',
    neutral: '#F3F6F5',
  };
  const textMap = {
    teal: MOBILE_COLORS.primary,
    coral: MOBILE_COLORS.coral,
    sage: MOBILE_COLORS.secondary,
    neutral: MOBILE_COLORS.textPrimary,
  };
  return (
    <View style={[styles.statTile, { backgroundColor: bgMap[tone] }]}>
      <Text style={[styles.statValue, { color: textMap[tone] }]}>{value}</Text>
      <Text style={styles.statLabel} numberOfLines={2}>
        {label}
      </Text>
    </View>
  );
}

export function StatusBadge({
  label,
  tone = 'neutral',
}: {
  label: string;
  tone?: 'success' | 'warning' | 'error' | 'neutral';
}) {
  const palette = {
    success: { bg: MOBILE_COLORS.successBg, fg: MOBILE_COLORS.successText },
    warning: { bg: MOBILE_COLORS.warningBg, fg: MOBILE_COLORS.warningText },
    error: { bg: MOBILE_COLORS.errorBg, fg: MOBILE_COLORS.errorText },
    neutral: { bg: '#EFF3F1', fg: MOBILE_COLORS.textSecondary },
  }[tone];

  return (
    <View style={[styles.statusBadge, { backgroundColor: palette.bg }]}>
      <Text style={[styles.statusBadgeText, { color: palette.fg }]}>{label}</Text>
    </View>
  );
}

export function BannerAlert({
  tone = 'info',
  title,
  message,
  actionLabel,
  onAction,
}: {
  tone?: 'info' | 'success' | 'warning' | 'error';
  title: string;
  message: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const stylesByTone = {
    info: { bg: '#EDF4F2', border: '#C9DED6', fg: MOBILE_COLORS.primary },
    success: { bg: MOBILE_COLORS.successBg, border: '#BFE0D0', fg: MOBILE_COLORS.successText },
    warning: { bg: MOBILE_COLORS.warningBg, border: MOBILE_COLORS.warningBorder, fg: MOBILE_COLORS.warningText },
    error: { bg: MOBILE_COLORS.errorBg, border: MOBILE_COLORS.errorBorder, fg: MOBILE_COLORS.errorText },
  }[tone];

  return (
    <View
      style={[
        styles.banner,
        { backgroundColor: stylesByTone.bg, borderColor: stylesByTone.border },
      ]}
    >
      <Text style={[styles.bannerTitle, { color: stylesByTone.fg }]}>{title}</Text>
      <Text style={[styles.bannerMessage, { color: stylesByTone.fg }]}>{message}</Text>
      {actionLabel && onAction ? (
        <TouchableOpacity onPress={onAction} style={styles.bannerAction}>
          <Text style={[styles.bannerActionText, { color: stylesByTone.fg }]}>{actionLabel}</Text>
        </TouchableOpacity>
      ) : null}
    </View>
  );
}

export function ActionButton({
  label,
  onPress,
  variant = 'primary',
  loading = false,
  disabled = false,
  icon,
  compact = false,
}: {
  label: string;
  onPress: () => void;
  variant?: 'primary' | 'coral' | 'secondary' | 'danger' | 'ghost';
  loading?: boolean;
  disabled?: boolean;
  icon?: string;
  compact?: boolean;
}) {
  const isDisabled = disabled || loading;
  const variantStyle = {
    primary: { bg: MOBILE_COLORS.primary, border: MOBILE_COLORS.primary, text: MOBILE_COLORS.white },
    coral: { bg: MOBILE_COLORS.coral, border: MOBILE_COLORS.coral, text: MOBILE_COLORS.white },
    secondary: { bg: MOBILE_COLORS.white, border: MOBILE_COLORS.border, text: MOBILE_COLORS.textPrimary },
    danger: { bg: MOBILE_COLORS.errorText, border: MOBILE_COLORS.errorText, text: MOBILE_COLORS.white },
    ghost: { bg: 'transparent', border: 'transparent', text: MOBILE_COLORS.primary },
  }[variant];

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={isDisabled}
      activeOpacity={0.8}
      style={[
        styles.btnBase,
        compact ? styles.btnCompact : null,
        {
          backgroundColor: variantStyle.bg,
          borderColor: variantStyle.border,
          opacity: isDisabled ? 0.55 : 1,
        },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={variantStyle.text} />
      ) : (
        <>
          {icon ? <Ionicons name={icon} size={18} color={variantStyle.text} /> : null}
          <Text style={[styles.btnText, { color: variantStyle.text }]}>{label}</Text>
        </>
      )}
    </TouchableOpacity>
  );
}

export function FieldInput({
  label,
  value,
  onChangeText,
  placeholder,
  multiline = false,
  secureTextEntry = false,
  keyboardType = 'default',
  autoCapitalize = 'sentences',
  hint,
  error,
  editable = true,
}: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  placeholder?: string;
  multiline?: boolean;
  secureTextEntry?: boolean;
  keyboardType?: 'default' | 'email-address' | 'numeric' | 'phone-pad' | 'url';
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  hint?: string;
  error?: string;
  editable?: boolean;
}) {
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor="#95A39D"
        multiline={multiline}
        secureTextEntry={secureTextEntry}
        keyboardType={keyboardType}
        autoCapitalize={autoCapitalize}
        editable={editable}
        style={[
          styles.fieldInput,
          multiline ? styles.fieldMultiline : null,
          !editable ? styles.fieldReadonly : null,
          error ? styles.fieldInputError : null,
        ]}
      />
      {hint && !error ? <Text style={styles.fieldHint}>{hint}</Text> : null}
      {error ? <Text style={styles.fieldError}>{error}</Text> : null}
    </View>
  );
}

export function ChipSelector<T extends string>({
  options,
  value,
  onChange,
}: {
  options: Array<{ value: T; label: string }>;
  value: T;
  onChange: (next: T) => void;
}) {
  return (
    <View style={styles.chipRow}>
      {options.map((opt) => {
        const selected = opt.value === value;
        return (
          <TouchableOpacity
            key={opt.value}
            onPress={() => onChange(opt.value)}
            style={[
              styles.chipBtn,
              selected ? styles.chipBtnSelected : styles.chipBtnIdle,
            ]}
          >
            <Text style={[styles.chipText, selected ? styles.chipTextSelected : styles.chipTextIdle]}>
              {opt.label}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

export function BottomSheetModal({
  visible,
  title,
  subtitle,
  onClose,
  children,
}: {
  visible: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalBackdrop}
      >
        <Pressable style={styles.modalOverlayClick} onPress={onClose} />
        <View style={styles.modalSheet}>
          <View style={styles.modalHandle} />
          <View style={styles.modalHeader}>
            <View style={styles.modalTitleWrap}>
              <Text style={styles.modalTitle}>{title}</Text>
              {subtitle ? <Text style={styles.modalSubtitle}>{subtitle}</Text> : null}
            </View>
            <TouchableOpacity onPress={onClose} style={styles.modalCloseBtn} accessibilityLabel="Fechar">
              <Ionicons name="close" size={22} color={MOBILE_COLORS.textSecondary} />
            </TouchableOpacity>
          </View>
          <ScrollView
            style={styles.modalBody}
            contentContainerStyle={styles.modalBodyContent}
            keyboardShouldPersistTaps="handled"
          >
            {children}
          </ScrollView>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  headerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
    backgroundColor: MOBILE_COLORS.white,
    borderBottomWidth: 1,
    borderBottomColor: MOBILE_COLORS.border,
  },
  headerTextWrap: {
    flex: 1,
    paddingRight: 10,
  },
  headerTitle: {
    fontSize: 18,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  headerSubRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 4,
  },
  headerSubtitle: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    flexShrink: 1,
  },
  connectionTag: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  connectionTagText: {
    fontSize: 11,
    fontWeight: '700',
  },
  headerActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
  },
  iconActionBtn: {
    width: 44,
    height: 44,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: '#F4F7F6',
  },
  badgeCircle: {
    position: 'absolute',
    top: 4,
    right: 4,
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    backgroundColor: MOBILE_COLORS.coral,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  badgeCircleText: {
    color: MOBILE_COLORS.white,
    fontSize: 10,
    fontWeight: '700',
  },
  tabBar: {
    flexDirection: 'row',
    backgroundColor: MOBILE_COLORS.white,
    borderTopWidth: 1,
    borderTopColor: MOBILE_COLORS.border,
    height: MOBILE_METRICS.tabBarHeight,
    paddingBottom: 6,
    paddingTop: 6,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 48,
  },
  tabIconWrap: {
    position: 'relative',
  },
  tabBadge: {
    position: 'absolute',
    top: -4,
    right: -10,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: MOBILE_COLORS.coral,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  tabBadgeText: {
    color: MOBILE_COLORS.white,
    fontSize: 10,
    fontWeight: '700',
  },
  tabLabel: {
    fontSize: 11,
    marginTop: 3,
  },
  tabLabelActive: {
    fontWeight: '700',
  },
  card: {
    backgroundColor: MOBILE_COLORS.white,
    borderRadius: MOBILE_METRICS.radiusCard,
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    padding: MOBILE_METRICS.spacingMd,
    gap: 10,
  },
  statTile: {
    flex: 1,
    minWidth: 130,
    borderRadius: 14,
    padding: 14,
    gap: 4,
  },
  statValue: {
    fontSize: 22,
    fontWeight: '800',
  },
  statLabel: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    fontWeight: '600',
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 4,
    borderRadius: 8,
    alignSelf: 'flex-start',
  },
  statusBadgeText: {
    fontSize: 11,
    fontWeight: '700',
  },
  banner: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 13,
    gap: 4,
  },
  bannerTitle: {
    fontSize: 13,
    fontWeight: '700',
  },
  bannerMessage: {
    fontSize: 12,
    lineHeight: 18,
  },
  bannerAction: {
    marginTop: 4,
    alignSelf: 'flex-start',
    paddingVertical: 6,
  },
  bannerActionText: {
    fontSize: 12,
    fontWeight: '700',
    textDecorationLine: 'underline',
  },
  btnBase: {
    minHeight: MOBILE_METRICS.minTouchTarget,
    borderRadius: MOBILE_METRICS.radiusButton,
    borderWidth: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  btnCompact: {
    minHeight: 44,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  btnText: {
    fontSize: 14,
    fontWeight: '700',
  },
  fieldWrap: {
    gap: 6,
  },
  fieldLabel: {
    fontSize: 12,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  fieldInput: {
    minHeight: MOBILE_METRICS.minTouchTarget,
    borderRadius: MOBILE_METRICS.radiusInput,
    borderWidth: 1,
    borderColor: MOBILE_COLORS.border,
    backgroundColor: MOBILE_COLORS.inputBg,
    paddingHorizontal: 14,
    paddingVertical: 11,
    fontSize: 14,
    color: MOBILE_COLORS.textPrimary,
  },
  fieldMultiline: {
    minHeight: 96,
    textAlignVertical: 'top',
  },
  fieldReadonly: {
    backgroundColor: '#EFF3F1',
    color: MOBILE_COLORS.textSecondary,
  },
  fieldInputError: {
    borderColor: MOBILE_COLORS.errorText,
  },
  fieldHint: {
    fontSize: 11,
    color: MOBILE_COLORS.textSecondary,
  },
  fieldError: {
    fontSize: 11,
    color: MOBILE_COLORS.errorText,
    fontWeight: '600',
  },
  chipRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  chipBtn: {
    minHeight: 40,
    paddingHorizontal: 13,
    paddingVertical: 9,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipBtnSelected: {
    backgroundColor: MOBILE_COLORS.primary,
    borderColor: MOBILE_COLORS.primary,
  },
  chipBtnIdle: {
    backgroundColor: MOBILE_COLORS.white,
    borderColor: MOBILE_COLORS.border,
  },
  chipText: {
    fontSize: 12,
    fontWeight: '700',
  },
  chipTextSelected: {
    color: MOBILE_COLORS.white,
  },
  chipTextIdle: {
    color: MOBILE_COLORS.textSecondary,
  },
  modalBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(18, 32, 28, 0.45)',
  },
  modalOverlayClick: {
    flex: 1,
  },
  modalSheet: {
    backgroundColor: MOBILE_COLORS.white,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '88%',
    paddingBottom: 20,
  },
  modalHandle: {
    width: 44,
    height: 5,
    borderRadius: 3,
    backgroundColor: '#D4DFDA',
    alignSelf: 'center',
    marginTop: 10,
    marginBottom: 4,
  },
  modalHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: 1,
    borderBottomColor: MOBILE_COLORS.border,
  },
  modalTitleWrap: {
    flex: 1,
    paddingRight: 10,
  },
  modalTitle: {
    fontSize: 17,
    fontWeight: '700',
    color: MOBILE_COLORS.textPrimary,
  },
  modalSubtitle: {
    fontSize: 12,
    color: MOBILE_COLORS.textSecondary,
    marginTop: 2,
  },
  modalCloseBtn: {
    width: 44,
    height: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalBody: {
    paddingHorizontal: 20,
  },
  modalBodyContent: {
    paddingTop: 14,
    paddingBottom: 26,
    gap: 14,
  },
});
