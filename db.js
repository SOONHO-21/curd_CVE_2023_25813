const { Sequelize, DataTypes } = require('sequelize');

// DB 연결 (MySQL)
const sequelize = new Sequelize('testdb', 'root', '1234', {
  host: 'localhost',
  dialect: 'mysql',
  dialectOptions: {
    charset: 'utf8mb4'
  },
  define: {
    charset: 'utf8mb4',
    collate: 'utf8mb4_general_ci'
  }
});

// Post 모델 정의
const Post = sequelize.define('Post', {
    title: { type: DataTypes.STRING, allowNull: false },
    content: { type: DataTypes.TEXT },
    userId: { type: DataTypes.INTEGER, allowNull: false }
}, {
  tableName: 'posts'
});

const User = sequelize.define('User', {
  username: {
    type: DataTypes.STRING,
    allowNull: false,
    unique: true   // 중복 불가
  },
  password: {
    type: DataTypes.STRING,
    allowNull: false
  }
}, {
  tableName: 'users'
});

module.exports = { sequelize, Post, User };