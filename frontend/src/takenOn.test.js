import assert from 'node:assert/strict'
import test from 'node:test'
import { clearGps, exifDate, oldest, takenOn, validDay, withoutLocation } from './takenOn.js'
import { useTestLanguage } from './i18n/testing.js'

await useTestLanguage('es')

const box = (name, ...data) => {
  const body = Buffer.concat(data.map((d) => Buffer.from(d)))
  const head = Buffer.alloc(8)
  head.writeUInt32BE(8 + body.length); head.write(name, 4)
  return Buffer.concat([head, body])
}
const mvhd = (date) => {
  const b = Buffer.alloc(20)
  if (date) b.writeUInt32BE(Date.parse(date) / 1000 + 2082844800, 4)
  return box('mvhd', b)
}
const video = (...moov) => new File([box('ftyp', 'qt  '), box('mdat', Buffer.alloc(5000)), box('moov', ...moov)], 'a.mov', { type: 'video/quicktime' })

test('la fecha de un video: la del iPhone si está; si no, la de creación; sin fecha, nada', async () => {
  assert.equal(await takenOn(video(mvhd('2024-07-15T12:00:00Z'))), '2024-07-15')
  assert.equal(await takenOn(video(mvhd('2026-01-02T12:00:00Z'), 'com.apple.quicktime.creationdate....2019-08-03T23:50:00+0200')), '2019-08-03')
  assert.equal(await takenOn(video(mvhd())), null)
  assert.equal(await takenOn(new File(['no es un video'], 'a.mp4', { type: 'video/mp4' })), null)
})

test('fechas imposibles o futuras no valen, y de varias se coge la más antigua', () => {
  const now = new Date(2026, 11, 30)
  assert.equal(validDay(2026, 12, 30, now), '2026-12-30')
  for (const d of [[2026, 12, 31], [0, 0, 0], [2025, 2, 30]]) assert.equal(validDay(...d, now), null)
  assert.equal(oldest([null, '2025-05-01', '2019-12-31', null]), '2019-12-31')
  assert.equal(oldest([null]), null)
})

test('al subir un video se quita el lugar y nada más', async () => {
  const f = video(mvhd('2024-07-15T12:00:00Z'), 'com.apple.quicktime.location.ISO6709 +40.4168-003.7038+650.000/ iPhone')
  const out = await withoutLocation(f)
  const text = Buffer.from(await out.arrayBuffer()).toString('latin1')
  assert.equal(out.size, f.size)
  assert.ok(!text.includes('40.4168') && !text.includes('003.7038') && text.includes('/ iPhone'))
  assert.equal(await takenOn(out), '2024-07-15')
})

test('la fecha de una foto: JPEG con exifr y HEIC buscando el EXIF', async () => {
  const v = new DataView(new ArrayBuffer(80))
  v.setUint32(0, 0x4d4d002a); v.setUint32(4, 8)
  v.setUint16(8, 1); v.setUint16(10, 0x8769); v.setUint16(12, 4); v.setUint32(14, 1); v.setUint32(18, 26)
  v.setUint16(26, 1); v.setUint16(28, 0x9003); v.setUint16(30, 2); v.setUint32(32, 20); v.setUint32(36, 44)
  const exif = Buffer.concat([Buffer.from('Exif\0\0'), Buffer.from(v.buffer)])
  exif.write('2021:06:05 10:00:00', 6 + 44)
  assert.equal(exifDate(new Uint8Array(exif)), '2021:06:05 10:00:00')
  const heic = new File([Buffer.from('....ftypheic....'), exif], 'a.heic', { type: 'image/heic' })
  assert.equal(await takenOn(heic), '2021-06-05')
  assert.equal(await takenOn(new File(['....ftypheic....'], 'a.heic', { type: 'image/heic' })), null)
  assert.equal(await takenOn(new File(['nada'], 'a.jpg', { type: 'image/jpeg' })), null)
})

test('el GPS de una foto se borra en su sitio, en los dos órdenes de bytes', () => {
  for (const little of [true, false]) {
    const v = new DataView(new ArrayBuffer(100))
    const u16 = (at, x) => v.setUint16(at, x, little)
    const u32 = (at, x) => v.setUint32(at, x, little)
    u16(10, little ? 0x4949 : 0x4d4d); u16(12, 42); u32(14, 8)      // el EXIF empieza en el byte 10
    u16(18, 2)                                                      // dos datos: orientación y GPS
    u16(20, 0x0112); u16(22, 3); u32(24, 1); u16(28, 6)
    u16(32, 0x8825); u16(34, 4); u32(36, 1); u32(40, 40)
    u16(50, 1); u16(52, 2); u16(54, 5); u32(56, 3); u32(60, 60)     // latitud: tres fracciones en el byte 70
    for (let i = 70; i < 94; i += 1) v.setUint8(i, 99)
    const bytes = new Uint8Array(v.buffer)
    assert.equal(clearGps(bytes), true)
    assert.ok(!bytes.includes(99))
    assert.equal(v.getUint16(28, little), 6)
    assert.equal(clearGps(bytes), false)                            // ya no queda nada
  }
})
