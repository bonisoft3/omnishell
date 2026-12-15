export default function Country() {
  return <ComboBox items="options" selectedKey="choice" onSelectionChange="country-select">
    <Label>Country</Label>
    <Input />
    <Button label="Show countries" />
    <Popover><ListBox itemKey="value" itemText="label" /></Popover>
  </ComboBox>;
}
