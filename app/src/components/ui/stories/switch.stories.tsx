import type { Meta, StoryObj } from '@storybook/react-vite';
import { useState } from 'react';
import { Switch } from '../switch';
import { Label } from '../label';

const meta = {
  title: 'Components/UI/Switch',
  component: Switch,
  parameters: {
    layout: 'centered',
  },
  tags: ['autodocs'],
} satisfies Meta<typeof Switch>;

export default meta;
type Story = StoryObj<typeof Switch>;

export const Default: Story = {
  render: function DefaultSwitchStory() {
    const [checked, setChecked] = useState(false);
    return <Switch aria-label="Enable notifications" checked={checked} onCheckedChange={setChecked} />;
  },
};

export const WithLabel: Story = {
  render: function WithLabelSwitchStory() {
    const [checked, setChecked] = useState(false);
    return (
      <div className="flex items-center space-x-2">
        <Switch id="airplane-mode" checked={checked} onCheckedChange={setChecked} />
        <Label htmlFor="airplane-mode">Airplane Mode</Label>
      </div>
    );
  },
};

export const Disabled: Story = {
  render: () => (
    <div className="space-y-4">
      <div className="flex items-center space-x-2">
        <Switch id="disabled-off" disabled />
        <Label htmlFor="disabled-off">Disabled (off)</Label>
      </div>
      <div className="flex items-center space-x-2">
        <Switch id="disabled-on" disabled checked />
        <Label htmlFor="disabled-on">Disabled (on)</Label>
      </div>
    </div>
  ),
};

export const Settings: Story = {
  render: function SettingsSwitchStory() {
    const [settings, setSettings] = useState({
      notifications: true,
      marketing: false,
      analytics: true,
    });

    return (
      <div className="space-y-4 w-[300px]">
        <div className="flex items-center justify-between">
          <Label htmlFor="notifications">Notifications</Label>
          <Switch
            id="notifications"
            checked={settings.notifications}
            onCheckedChange={(checked) =>
              setSettings({ ...settings, notifications: checked })
            }
          />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="marketing">Marketing emails</Label>
          <Switch
            id="marketing"
            checked={settings.marketing}
            onCheckedChange={(checked) =>
              setSettings({ ...settings, marketing: checked })
            }
          />
        </div>
        <div className="flex items-center justify-between">
          <Label htmlFor="analytics">Analytics</Label>
          <Switch
            id="analytics"
            checked={settings.analytics}
            onCheckedChange={(checked) =>
              setSettings({ ...settings, analytics: checked })
            }
          />
        </div>
      </div>
    );
  },
};

const STATES = [
  { name: 'off', props: { checked: false } },
  { name: 'on', props: { checked: true } },
  { name: 'disabled off', props: { checked: false, disabled: true } },
  { name: 'disabled on', props: { checked: true, disabled: true } },
] as const;

const SURFACES = [
  { name: 'Page', className: 'bg-background' },
  { name: 'Card', className: 'bg-card' },
  { name: 'Popover', className: 'bg-popover' },
  { name: 'Muted', className: 'bg-muted' },
] as const;

/**
 * Every state in both sizes, on each surface a switch sits on. The off track is
 * what draws the control's boundary, so it has to stand out from all of them
 * (3:1 in the dark theme, WCAG 1.4.11).
 */
const renderStates = () => (
  <div className="w-fit overflow-hidden rounded-md border">
    {SURFACES.map((surface) => (
      <div
        className={`flex items-center justify-between gap-6 px-4 py-3 text-foreground ${surface.className}`}
        key={surface.name}
      >
        <span className="w-16 text-sm">{surface.name}</span>
        <div className="flex items-center gap-3">
          {(['default', 'sm'] as const).flatMap((size) =>
            STATES.map((state) => (
              <Switch
                aria-label={`${surface.name}, ${size}, ${state.name}`}
                key={`${size}-${state.name}`}
                size={size}
                {...state.props}
              />
            )),
          )}
        </div>
      </div>
    ))}
  </div>
);

export const StatesLight: Story = {
  globals: { theme: 'light' },
  render: renderStates,
};

export const StatesDark: Story = {
  globals: { theme: 'dark' },
  render: renderStates,
};
