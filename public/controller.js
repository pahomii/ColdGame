const socket = io();
const params = new URLSearchParams(location.search);
const roomId = params.get('room');
let myPlayer = null;
let currentRoom = null;

const $ = (id) => document