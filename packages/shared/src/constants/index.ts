import type { NavKey } from '../types';

export { NavKey };

export const APP_NAME = '交通规划AI工作流系统';
export const APP_NAME_EN = 'Transportation Planning AI Workflow';

export const LAYOUT = {
  HEADER_HEIGHT: 44,
  SIDEBAR_WIDTH: 220,
  SIDEBAR_COLLAPSED_WIDTH: 56,
  CHAT_PANEL_WIDTH: 320,
} as const;

export const NAV_ITEMS: ReadonlyArray<{ key: NavKey; label: string; icon: string }> = [
  { key: 'home',      label: '主页',     icon: 'HomeIcon' },
  { key: 'workspace', label: '工作空间', icon: 'LayoutIcon' },
  { key: 'map',       label: '地图',     icon: 'GlobeIcon' },
  { key: 'assets',    label: '资产',     icon: 'ArchiveIcon' },
  { key: 'templates', label: '模板',     icon: 'LayersIcon' },
];

