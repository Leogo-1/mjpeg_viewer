const express = require('express');
const cors = require('cors');
const multer = require('multer');
const { v4: uuidv4 } = require('uuid');
const fs = require('fs-extra');
const path = require('path');
const morgan = require('morgan');
require('dotenv').config();

const app = express();
const PORT = process.env.PORT || 3001;
const RECORDINGS_DIR = process.env.RECORDINGS_DIR || './data/recordings';

// Создаем директории
fs.ensureDirSync(RECORDINGS_DIR);
fs.ensureDirSync('./logs');

// ===== MIDDLEWARE =====
app.use(cors({
  origin: process.env.ALLOWED_ORIGINS ? process.env.ALLOWED_ORIGINS.split(',') : '*',
  credentials: true
}));
app.use(express.json({ limit: '500mb' }));
app.use(morgan('combined'));

// ===== РАЗДАЕМ СТАТИКУ (ФРОНТЕНД) =====
// Сначала ищем в папке public, потом в frontend
app.use(express.static(path.join(__dirname, 'public')));
app.use(express.static(path.join(__dirname, '../frontend')));

// Статика для скачивания записей
app.use('/recordings', express.static(RECORDINGS_DIR));

// ===== НАСТРОЙКА MULTER =====
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    cb(null, RECORDINGS_DIR);
  },
  filename: (req, file, cb) => {
    const cameraName = req.body.cameraName || 'unknown';
    const date = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
    const ext = path.extname(file.originalname) || '.webm';
    const filename = `${cameraName}_${date}${ext}`;
    cb(null, filename);
  }
});

const upload = multer({
  storage: storage,
  limits: {
    fileSize: process.env.MAX_FILE_SIZE || 500 * 1024 * 1024
  },
  fileFilter: (req, file, cb) => {
    const allowedTypes = ['video/webm', 'video/mp4', 'video/ogg', 'video/quicktime'];
    if (allowedTypes.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Неподдерживаемый формат видео'), false);
    }
  }
});

// ===== API ЭНДПОИНТЫ =====

// Health check
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    timestamp: new Date().toISOString(),
    recordingsDir: RECORDINGS_DIR,
    version: '1.0.0'
  });
});

// GET /api/recordings - Список записей
app.get('/api/recordings', async (req, res) => {
  try {
    const files = await fs.readdir(RECORDINGS_DIR);
    const recordings = files
      .filter(file => {
        const ext = path.extname(file).toLowerCase();
        return ['.webm', '.mp4', '.ogg', '.mkv', '.mov'].includes(ext);
      })
      .map(file => {
        const stats = fs.statSync(path.join(RECORDINGS_DIR, file));
        const nameParts = file.split('_');
        const cameraName = nameParts.length > 1 ? nameParts[0] : 'unknown';
        
        return {
          id: file,
          name: cameraName,
          filename: file,
          size: stats.size,
          sizeFormatted: (stats.size / 1024 / 1024).toFixed(2) + ' MB',
          date: stats.mtime,
          dateFormatted: stats.mtime.toLocaleString('ru-RU'),
          url: `/recordings/${file}`,
          downloadUrl: `/api/recordings/download/${file}`
        };
      })
      .sort((a, b) => b.date - a.date);
    
    res.json({
      success: true,
      count: recordings.length,
      recordings: recordings
    });
  } catch (error) {
    console.error('Ошибка получения списка:', error);
    res.status(500).json({
      success: false,
      error: 'Ошибка сервера'
    });
  }
});

// POST /api/recordings/upload - Загрузка видео
app.post('/api/recordings/upload', upload.single('video'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({
        success: false,
        error: 'Файл не загружен'
      });
    }

    const cameraName = req.body.cameraName || 'unknown';
    const cameraId = req.body.cameraId || 'unknown';
    
    console.log(`✅ Видео загружено: ${req.file.filename} (${cameraName})`);
    
    res.json({
      success: true,
      message: 'Видео успешно загружено',
      recording: {
        id: req.file.filename,
        name: cameraName,
        filename: req.file.filename,
        size: req.file.size,
        sizeFormatted: (req.file.size / 1024 / 1024).toFixed(2) + ' MB',
        date: new Date().toISOString(),
        url: `/recordings/${req.file.filename}`,
        downloadUrl: `/api/recordings/download/${req.file.filename}`
      }
    });
  } catch (error) {
    console.error('Ошибка загрузки:', error);
    if (req.file && req.file.path) {
      await fs.remove(req.file.path);
    }
    res.status(500).json({
      success: false,
      error: 'Ошибка сервера при загрузке'
    });
  }
});

// GET /api/recordings/download/:filename - Скачать
app.get('/api/recordings/download/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    const filePath = path.join(RECORDINGS_DIR, filename);
    
    if (!await fs.pathExists(filePath)) {
      return res.status(404).json({
        success: false,
        error: 'Файл не найден'
      });
    }
    
    res.download(filePath);
  } catch (error) {
    console.error('Ошибка скачивания:', error);
    res.status(500).json({
      success: false,
      error: 'Ошибка сервера'
    });
  }
});

// DELETE /api/recordings/:filename - Удалить
app.delete('/api/recordings/:filename', async (req, res) => {
  try {
    const filename = req.params.filename;
    const filePath = path.join(RECORDINGS_DIR, filename);
    
    if (!await fs.pathExists(filePath)) {
      return res.status(404).json({
        success: false,
        error: 'Файл не найден'
      });
    }
    
    await fs.remove(filePath);
    console.log(`🗑 Видео удалено: ${filename}`);
    
    res.json({
      success: true,
      message: 'Видео удалено'
    });
  } catch (error) {
    console.error('Ошибка удаления:', error);
    res.status(500).json({
      success: false,
      error: 'Ошибка сервера'
    });
  }
});

// GET /api/stats - Статистика
app.get('/api/stats', async (req, res) => {
  try {
    const files = await fs.readdir(RECORDINGS_DIR);
    const videoFiles = files.filter(f => 
      ['.webm', '.mp4', '.ogg', '.mkv', '.mov'].includes(path.extname(f).toLowerCase())
    );
    
    let totalSize = 0;
    videoFiles.forEach(file => {
      const stats = fs.statSync(path.join(RECORDINGS_DIR, file));
      totalSize += stats.size;
    });
    
    res.json({
      totalRecordings: videoFiles.length,
      totalSize: (totalSize / 1024 / 1024 / 1024).toFixed(2) + ' GB',
      totalSizeBytes: totalSize,
      recordingsDir: RECORDINGS_DIR
    });
  } catch (error) {
    res.status(500).json({ error: 'Ошибка получения статистики' });
  }
});

// ===== ВСЕ ОСТАЛЬНЫЕ ЗАПРОСЫ - ОТДАЕМ INDEX.HTML =====
app.get('*', (req, res) => {
  // Проверяем, что это не API запрос
  if (req.path.startsWith('/api/')) {
    return res.status(404).json({ error: 'API endpoint not found' });
  }
  
  // Ищем index.html
  const publicPath = path.join(__dirname, 'public', 'index.html');
  const frontendPath = path.join(__dirname, '../frontend', 'index.html');
  
  if (fs.existsSync(publicPath)) {
    res.sendFile(publicPath);
  } else if (fs.existsSync(frontendPath)) {
    res.sendFile(frontendPath);
  } else {
    res.status(404).send('index.html not found');
  }
});

// ===== ЗАПУСК =====
app.listen(PORT, () => {
  console.log(`🚀 Сервер запущен на порту ${PORT}`);
  console.log(`📁 Записи хранятся в: ${RECORDINGS_DIR}`);
  console.log(`🌐 API: http://localhost:${PORT}/api`);
  console.log(`🌐 Фронтенд: http://localhost:${PORT}`);
  console.log(`📊 Health: http://localhost:${PORT}/api/health`);
});