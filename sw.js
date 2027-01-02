self.addEventListener('push',e=>e.waitUntil(self.registration.showNotification('Aura',{body:e.data.json().body,icon:'icon.svg'})));
self.addEventListener('notificationclick',e=>{e.notification.close();e.waitUntil(clients.openWindow('/'))});
