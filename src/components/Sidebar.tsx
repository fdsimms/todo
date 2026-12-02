import React, { useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { useAskClaudeStore } from '../store/useAskClaudeStore';
import { MenuPanel } from './MenuPanel';
import { SidebarRail } from './SidebarRail';
import { useSettingsStore } from '../store/useSettingsStore';
import { useColors } from '../theme/ThemeContext';
import { SIDEBAR_RAIL_WIDTH, sidebarOpenWidthFor } from '../utils/frameWidth';
import { PaneDivider } from './PaneDivider';

interface Props {
  activeTab: string;
  onNavigate: (route: string) => void;
  onOpenSettings: () => void;
  onOpenSettingsEntry?: (entryId: string) => void;
  onSearchEverything?: (query: string) => void;
}

/**
 * The side menu as a column that is always on screen, for a window wide enough
 * to spare one (`sidebarWidthFor`). It is the drawer's own content
 * (`MenuPanel`) on a flat surface: same rows, same find field, same hubs, so
 * nothing in the menu can exist in one and not the other. Narrower windows
 * keep the drawer and the tab bar. Folded (`sidebarCollapsed`) it is
 * `SidebarRail`, the same rows as icons. Open, its right edge drags to resize
 * it (`sidebarWidth`, `PaneDivider`); the strip that takes the drag sits just
 * inside the edge, since a touch outside a view's bounds never reaches it.
 */
export function Sidebar({ activeTab, onNavigate, onOpenSettings, onOpenSettingsEntry, onSearchEverything }: Props) {
  const colors = useColors();
  const collapsed = useSettingsStore(s => s.sidebarCollapsed);
  const savedWidth = useSettingsStore(s => s.sidebarWidth);
  const [liveWidth, setLiveWidth] = useState<number | null>(null);
  const openWidth = liveWidth ?? sidebarOpenWidthFor(savedWidth);
  return (
    <View
      style={[
        styles.sidebar,
        { width: collapsed ? SIDEBAR_RAIL_WIDTH : openWidth },
        { backgroundColor: colors.bgSunken, borderRightColor: colors.separator },
      ]}
    >
      {collapsed ? (
        <SidebarRail
          activeTab={activeTab}
          onNavigate={onNavigate}
          onOpenSettings={onOpenSettings}
          onOpenAskClaude={() => useAskClaudeStore.getState().show()}
        />
      ) : (
      <MenuPanel
        variant="sidebar"
        onScreen
        activeTab={activeTab}
        onNavigate={onNavigate}
        onOpenSettings={onOpenSettings}
        onOpenAskClaude={() => useAskClaudeStore.getState().show()}
        onOpenSettingsEntry={onOpenSettingsEntry}
        onSearchEverything={onSearchEverything}
      />
      )}
      {!collapsed && (
        <PaneDivider
          position={{ right: 0 }}
          width={openWidth}
          grows="right"
          clamp={sidebarOpenWidthFor}
          onLive={setLiveWidth}
          onCommit={w => useSettingsStore.getState().setSidebarWidth(w)}
          onReset={() => useSettingsStore.getState().setSidebarWidth(null)}
          label="Sidebar width"
          align="end"
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  sidebar: {
    borderRightWidth: StyleSheet.hairlineWidth,
  },
});
