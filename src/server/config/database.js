'use strict';

const mongoose = require('mongoose');

const mongooseOptions = {
  dbName: process.env.DB_NAME,
  serverSelectionTimeoutMS: 5000,
  socketTimeoutMS: 45000,
  connectTimeoutMS: 10000,
  maxPoolSize: 10,
  minPoolSize: 5,
  retryWrites: true,
  retryReads: true,
  // Ağ trafiği sıkıştırılır (Node'da yerleşik zlib; sunucu desteklemezse sıkıştırmasız sürer). Kitap
  // metinleri gibi büyük okumalar yaklaşık iki kat hızlı gelir.
  compressors: ['zlib']
};

let lifecycleRegistered = false;

function registerDatabaseLifecycle() {
  if (lifecycleRegistered) return;
  lifecycleRegistered = true;
  mongoose.connection.on('error', error => {
    console.error('MongoDB bağlantı hatası:', error);
  });

  mongoose.connection.on('disconnected', () => {
    console.log('MongoDB bağlantısı kesildi');
  });

}

function connectDatabase() {
  registerDatabaseLifecycle();
  return mongoose.connect(process.env.MONGO_URI, mongooseOptions)
    .then(() => {
      console.log('MongoDB bağlantısı başarılı');
      return mongoose.connection;
    })
    .catch(error => {
      console.error('MongoDB bağlantı hatası:', error);
      throw error;
    });
}

function isDatabaseConnected() {
  return mongoose.connection.readyState === 1;
}

async function closeDatabase() {
  if (mongoose.connection.readyState === 0) return;
  await mongoose.connection.close();
  console.log('MongoDB bağlantısı kapatıldı');
}

module.exports = {
  closeDatabase,
  connectDatabase,
  isDatabaseConnected,
  mongooseOptions,
  registerDatabaseLifecycle
};
