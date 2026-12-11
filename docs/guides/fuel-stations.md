# Fuel stations: where you fill up

The **Stations** tab under **Fuel** shows where you filled up, the petrol pumps you confirm behind
those fill-ups, and what you spent at each one. Everything comes from the fill-ups you log; nothing
is tracked in the background.

## Recording where you fill up

When you add a fill-up, the form asks your browser for your position once, when it opens, and looks
up the address. Your browser asks your permission the first time.

- The location is read-only. Use the refresh button to take it again, or remove it.
- If you allow nothing, or your browser can't find you, the fill-up still saves without a location.
- Logging a fill-up later, somewhere else? The form warns that the location is where you are now, not
  the pump. Remove it if it's wrong.
- **Turn it off:** Settings → Vehicles & shortcuts → **Record fill-up locations**. Off, the form asks for your
  position only when you tap **Record location** for that fill-up.

A location is only where your device was. It is never treated as a petrol pump until you say which
pump it was.

## The map

The Stations tab maps your fill-ups that have a location, for the vehicle you're on or every
vehicle, and for the dates and fuel you choose. Viewing it never asks for your position. Fill-ups
with a confirmed station stand out in colour; the others read "Fill-up". Select one to see its
details, edit it, or open the place in Google Maps.

Fill-ups saved without a location stay in your history and every total; they just aren't on the
map, and the page says how many.

## Identifying the station

Select a fill-up on the map and choose **Identify station**.

1. **Your stations nearby** come first: pumps you've confirmed before, within 500 m of the fill-up.
2. **Search OpenStreetMap** looks for petrol pumps around the fill-up. It only runs when you tap it,
   and it sends the fill-up's position (nothing else about you) to OpenStreetMap's search service.
3. **Not listed?** Type the pump's name; it's saved as a station of your own at the fill-up's
   position.

Each result shows how far it is and how sure the match is: **Likely match** only when one pump is
clearly the nearest and the position was taken around the time of the fill-up; **Possible** or **Far** otherwise.
Nothing is chosen for you, even when only one pump is close. Two pumps close together stay two
stations.

To fix a mistake, choose **Change station**, or **Remove station from this fill-up**.

### Past fill-ups

The line above the map says how many fill-ups have a location but no station. Tap **identify their
stations** to show only those on the map, then identify them one by one. **Show all** brings back
every fill-up. Fill-ups saved without a location can't be placed.

## Your stations and a station's page

**Your stations** ranks the pumps you've confirmed by visits, spend, fuel bought or the latest visit,
with each one's share of your fuel spend for the same filters. Open one to see:

- visits, total and average spend, fuel bought, first and last visit, and the vehicle that used it
  most;
- spending by month;
- every fill-up there, each opening the fill-up itself;
- **Mileage observations**, explained below;
- its location and, if you want, a new name (renaming changes it on every fill-up and its expense).

A station disappears when no fill-up is linked to it any more.

### What "observed mileage" means

AutoMate measures mileage with the full-tank method: from one full tank to the next. A run counts for
a station only when the full tank that started it, and any top-ups before the next full tank, were
all bought there. The station page shows the mileage over those runs next to the vehicle's own
figure, from **3 runs** up, and always says how many runs it's based on.

This is what you got after filling up there, not a measure of the fuel. Driving, traffic, AC, roads
and the vehicle's condition change mileage too, so a difference between pumps doesn't mean one sells
better fuel.

## Privacy

- **Stored with your account:** each fill-up's position, its accuracy and when it was taken, its
  address, and the stations you confirm. No one else can see them.
- **Sent to free OpenStreetMap services:** your position when the form looks up an address, a
  fill-up's position when you tap **Search OpenStreetMap**, and the map tiles your screen shows. Your
  name, email and vehicles are never sent.
- **Exports:** the fuel CSV has each fill-up's station and address, not coordinates. A full backup
  includes positions and stations so a restore can bring them back.
- **Deleting:** remove a location or a station from a fill-up at any time. Deleting a fill-up, a
  vehicle or your account deletes its locations, and any station left without a fill-up.

Map data © OpenStreetMap contributors.
