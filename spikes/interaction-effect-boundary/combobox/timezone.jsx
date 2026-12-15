import {ComboBox, Label, Input, Button, Popover, ListBox, ListBoxItem} from 'react-aria-components';

export default function TimezonePicker({zones, value, onChange}) {
  const available = [...zones].sort((a, b) => a.label < b.label ? -1 : a.label > b.label ? 1 : 0);
  return (
    <ComboBox value={value} onChange={onChange} disabledKeys={zones.filter(zone => zone.unavailable).map(zone => zone.key)}>
      <Label>Meeting time zone</Label>
      <Input />
      <Button aria-label="Show time zones">▼</Button>
      <Popover>
        <ListBox>
          {available.map(zone => (
            <ListBoxItem id={zone.key} textValue={zone.label}>
              {zone.label}
            </ListBoxItem>
          ))}
        </ListBox>
      </Popover>
    </ComboBox>
  );
}
