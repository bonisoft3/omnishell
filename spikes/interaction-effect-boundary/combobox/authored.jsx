import {ComboBox,Label,Input,Button,Popover,ListBox,ListBoxItem} from 'react-aria-components';
export function Country({countries,value,onChange}) {
 return <ComboBox value={value} onChange={onChange} disabledKeys={countries.filter(country=>!country.available).map(country=>country.code)}>
  <Label>Shipping country</Label><Input placeholder="Find a country"/><Button aria-label="Show countries">▼</Button>
  <Popover><ListBox>{countries.map(country=><ListBoxItem key={country.code} id={country.code} textValue={country.name}>{country.name}</ListBoxItem>)}</ListBox></Popover>
 </ComboBox>;
}
export function Assignee({people,value,onChange}) {
 return <ComboBox value={value} onChange={onChange} disabledKeys={people.filter(person=>person.away).map(person=>person.userId)}>
  <Label>Assign reviewer</Label><Input placeholder="Find a teammate"/><Button aria-label="Show reviewers">▼</Button>
  <Popover><ListBox>{people.map(person=><ListBoxItem id={person.userId} textValue={person.displayName}>{person.displayName}</ListBoxItem>)}</ListBox></Popover>
 </ComboBox>;
}

export {default as Timezone} from './timezone.jsx';
