package terminal

station: #Combobox & {
 label: "Arrival station"
 options: [
  {id: "lisbon-oriente", label: "Lisboa Oriente", disabled: false, order: 30},
  {id: "porto-campanha", label: "Porto Campanhã", disabled: false, order: 10},
  {id: "coimbra-b", label: "Coimbra B", disabled: true, order: 20},
  {id: "faro-central", label: "Faro", disabled: false, order: 40},
 ]
 value: "lisbon-oriente"
 output: {entity: "trip_preferences", id: "weekend", field: "arrival_station"}
}
